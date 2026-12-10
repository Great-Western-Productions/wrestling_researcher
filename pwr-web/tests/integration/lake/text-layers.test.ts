import { readFile, writeFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type OcrTools, ocrPending } from "@/lake/steps/magazine-text";
import { transcribePending } from "@/lake/steps/video-transcript";
import { S3Store } from "@/lake/storage";
import type { TranscriptLayer } from "@/lake/transcripts/client";
import { lake_derivatives, lake_objects } from "@/lib/db/schema/lake";
import { recordReview } from "@/lib/db-ops/lake-reviews";
import { closeTestDb, withTx } from "../../helpers/db";
import { startMinio } from "../../helpers/minio";

const RAW = "pw-raw";
const CURATED = "pw-curated";
const NOW = () => new Date("2026-12-09T03:04:05Z");

let minio: StartedTestContainer;
let store: S3Store;

beforeAll(async () => {
  const started = await startMinio([RAW, CURATED]);
  minio = started.container;
  store = new S3Store(started.config);
  await store.put(RAW, "publications/iw/1969-05/iw.pdf", "%PDF-a", "application/pdf");
  await store.put(RAW, "publications/iw/1969-06/iw.pdf", "%PDF-b", "application/pdf");
}, 180_000);

afterAll(async () => {
  await minio?.stop();
  await closeTestDb();
});

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

const TSV = (word: string) =>
  [
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
    "1\t1\t0\t0\t0\t0\t0\t0\t2550\t3300\t-1\t",
    `5\t1\t1\t1\t1\t1\t100\t200\t300\t60\t95\t${word}`,
  ].join("\n");

function fakeOcr(): OcrTools & { rendered: string[] } {
  const rendered: string[] = [];
  return {
    rendered,
    pageCount: async () => 2,
    renderPage: async (_file, page, longSide, format, out) => {
      rendered.push(`${page}@${longSide}.${format}`);
      await writeFile(out, `${format}-${page}`);
    },
    ocr: async (png) => TSV(`WORD${png.endsWith("p1.png") ? 1 : 2}`),
  };
}

async function pdfs(tx: Tx) {
  const base = { bucket: RAW, size_bytes: 6, content_type: "application/pdf", stage: "indexed" };
  return tx
    .insert(lake_objects)
    .values([
      { ...base, key: "publications/iw/1969-05/iw.pdf", sha256: "a", source_kind: "publication" },
      { ...base, key: "publications/iw/1969-06/iw.pdf", sha256: "b", source_kind: "publication" },
    ])
    .returning({ id: lake_objects.id });
}

describe("ocrPending", () => {
  it("writes page images and OCR text for each PDF, once", async () => {
    await withTx(async (db) => {
      const [a, b] = await pdfs(db);
      // A duplicate and a dropped PDF get no layer.
      const base = { bucket: RAW, size_bytes: 6, content_type: "application/pdf" };
      await db.insert(lake_objects).values([
        { ...base, key: "drive/x/copy.pdf", sha256: "a", source_kind: "drive", duplicate_of: a.id },
        { ...base, key: "drive/x/junk.pdf", sha256: "z", source_kind: "drive", stage: "dropped" },
      ]);
      const tools = fakeOcr();
      const opts = { db, store, tools, curatedBucket: CURATED, now: NOW };

      expect(await ocrPending({ ...opts, limit: 1 })).toBe(1);
      expect(await ocrPending(opts)).toBe(1);
      expect(await ocrPending(opts)).toBe(0);

      const rows = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.purpose, "ocr"));
      expect(rows.map((r) => r.object_id).sort()).toEqual([a.id, b.id].sort());
      const prefix = `text/${a.id}/ocr-20261209T030405`;
      expect(rows.find((r) => r.object_id === a.id)).toMatchObject({
        bucket: CURATED,
        key: prefix,
        made_by: "tesseract",
      });

      const page2 = JSON.parse((await store.getText(CURATED, `${prefix}/0002.json`)) ?? "{}");
      expect(page2).toEqual({
        page: 2,
        width: 2550,
        height: 3300,
        text: "WORD2",
        words: [[0, 5, 100, 200, 400, 260]],
      });
      expect(await store.getText(CURATED, `${prefix}/0001.jpg`)).toBe("jpeg-1");
      expect(tools.rendered).toContain("1@3300.png");
      expect(tools.rendered).toContain("1@1650.jpeg");
    });
  });

  it("skips a PDF whose pages cannot be read and carries on", async () => {
    await withTx(async (db) => {
      const [a, b] = await pdfs(db);
      const tools = fakeOcr();
      tools.pageCount = async (file) => {
        throw new Error(`broken ${file.length > 0}`);
      };
      const lines: string[] = [];
      const done = await ocrPending({
        db,
        store,
        tools,
        curatedBucket: CURATED,
        now: NOW,
        log: (l) => lines.push(l),
      });
      expect(done).toBe(0);
      expect(lines.join("\n")).toContain(`object ${a.id}`);
      expect(lines.join("\n")).toContain(`object ${b.id}`);
    });
  });
  it("keeps the rest of a PDF when one page cannot be read", async () => {
    await withTx(async (db) => {
      const [a] = await pdfs(db);
      const tools = fakeOcr();
      tools.pageCount = async () => 3;
      const render = tools.renderPage;
      tools.renderPage = async (file, page, longSide, format, out) => {
        if (page === 2) throw new Error("Syntax Error: Kid object (page 2) is wrong type");
        return render(file, page, longSide, format, out);
      };
      const opts = { db, store, tools, curatedBucket: CURATED, now: NOW, limit: 1 };

      expect(await ocrPending(opts)).toBe(1);
      const prefix = `text/${a.id}/ocr-20261209T030405`;
      const page2 = JSON.parse((await store.getText(CURATED, `${prefix}/0002.json`)) ?? "{}");
      expect(page2).toMatchObject({ page: 2, text: "", words: [] });
      expect(page2.unreadable).toContain("Kid object");
      expect(await store.getText(CURATED, `${prefix}/0002.jpg`)).toBeNull();
      expect(await store.getText(CURATED, `${prefix}/0003.jpg`)).toBe("jpeg-3");
    });
  });

  it("fails the PDF, not the page, when storage fails", async () => {
    await withTx(async (db) => {
      await pdfs(db);
      const tools = fakeOcr();
      const flaky = Object.create(store) as typeof store;
      flaky.put = async (bucket, key, body, type) => {
        if (key.endsWith("0001.jpg")) throw new Error("Silo unavailable");
        return store.put(bucket, key, body, type);
      };
      const opts = { db, store: flaky, tools, curatedBucket: CURATED, now: NOW, limit: 1 };
      expect(await ocrPending(opts)).toBe(0);
      const rows = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.purpose, "ocr"));
      expect(rows).toHaveLength(0);
    });
  });

  it("fails a PDF when no page can be read", async () => {
    await withTx(async (db) => {
      await pdfs(db);
      const tools = fakeOcr();
      tools.renderPage = async () => {
        throw new Error("bad");
      };
      const opts = { db, store, tools, curatedBucket: CURATED, now: NOW, limit: 1 };
      expect(await ocrPending(opts)).toBe(0);
    });
  });

  it("reads several pages at once", async () => {
    await withTx(async (db) => {
      const [a] = await pdfs(db);
      const tools = fakeOcr();
      tools.pageCount = async () => 8;
      let inFlight = 0;
      let most = 0;
      const ocr = tools.ocr;
      tools.ocr = async (png) => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((r) => setTimeout(r, 20));
        inFlight--;
        return ocr(png);
      };
      const opts = {
        db,
        store,
        tools,
        curatedBucket: CURATED,
        now: NOW,
        limit: 1,
        pageConcurrency: 4,
      };

      expect(await ocrPending(opts)).toBe(1);
      expect(most).toBe(4);
      const prefix = `text/${a.id}/ocr-20261209T030405`;
      for (let p = 1; p <= 8; p++) {
        const page = JSON.parse((await store.getText(CURATED, `${prefix}/000${p}.json`)) ?? "{}");
        expect(page.page).toBe(p);
      }
    });
  });

  it("backs off a PDF that failed so the next one gets its turn", async () => {
    await withTx(async (db) => {
      const [a, b] = await pdfs(db);
      const tools = fakeOcr();
      // The first PDF never opens; the second is fine.
      tools.pageCount = async (file) => {
        if ((await readFile(file, "utf8")) === "%PDF-a") throw new Error("unreadable");
        return 2;
      };
      let now = NOW();
      const failures = new Map();
      const opts = {
        db,
        store,
        tools,
        curatedBucket: CURATED,
        limit: 1,
        failures,
        now: () => now,
      };

      expect(await ocrPending(opts)).toBe(0);
      expect(failures.get(a.id)).toMatchObject({ tries: 1 });
      // Still backing off: the next pass takes the second PDF.
      expect(await ocrPending(opts)).toBe(1);
      expect(await ocrPending(opts)).toBe(0);
      const done = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.purpose, "ocr"));
      expect(done.map((r) => r.object_id)).toEqual([b.id]);

      // An hour on, the first PDF is tried again, and waits twice as long after.
      now = new Date(NOW().getTime() + 60 * 60 * 1000);
      expect(await ocrPending(opts)).toBe(0);
      expect(failures.get(a.id)).toMatchObject({ tries: 2 });
      expect(failures.get(a.id).retryAt).toEqual(new Date(now.getTime() + 2 * 60 * 60 * 1000));
    });
  });
});

describe("transcribePending", () => {
  async function videos(db: Tx) {
    const base = { bucket: RAW, size_bytes: 9, content_type: "video/mp4", stage: "indexed" };
    return db
      .insert(lake_objects)
      .values([
        {
          ...base,
          key: "youtube/AAAAAAAAAAA/a.mp4",
          sha256: "va",
          source_kind: "youtube",
          youtube_id: "AAAAAAAAAAA",
        },
        {
          ...base,
          key: "youtube/BBBBBBBBBBB/b.mp4",
          sha256: "vb",
          source_kind: "youtube",
          youtube_id: "BBBBBBBBBBB",
        },
        {
          ...base,
          key: "youtube/CCCCCCCCCCC/c.mp4",
          sha256: "vc",
          source_kind: "youtube",
          youtube_id: "CCCCCCCCCCC",
          source_available: false,
        },
        { ...base, key: "drive/W/restored/d.mp4", sha256: "vd", source_kind: "drive" },
        {
          ...base,
          key: "youtube/EEEEEEEEEEE/e.mp4",
          sha256: "ve",
          source_kind: "youtube",
          youtube_id: "EEEEEEEEEEE",
        },
      ])
      .returning({ id: lake_objects.id });
  }

  it("fetches transcripts for kept videos still on YouTube, once each", async () => {
    await withTx(async (db) => {
      const [a, b, c, d, e] = await videos(db);
      for (const v of [a, c, d, e])
        await recordReview(db, v.id, { decision: "keep", kind: "match" }, null);
      await recordReview(db, b.id, { decision: "drop", kind: null }, null);

      const asked: string[][] = [];
      const fetch = async (
        ids: string[],
        onBatch: (layers: Map<string, TranscriptLayer>) => Promise<void>,
      ) => {
        asked.push(ids);
        const m = new Map<string, TranscriptLayer>();
        if (ids.includes("AAAAAAAAAAA"))
          m.set("AAAAAAAAAAA", { text: "Welcome back", segments: [[0, 12, 0, 2.5]] });
        // EEEEEEEEEEE has no captions; the service answers with an empty layer.
        if (ids.includes("EEEEEEEEEEE")) m.set("EEEEEEEEEEE", { text: "", segments: [] });
        await onBatch(m);
      };
      const opts = { db, store, fetch, curatedBucket: CURATED, now: NOW };

      expect(await transcribePending(opts)).toBe(2);
      expect(asked).toEqual([["AAAAAAAAAAA", "EEEEEEEEEEE"]]);

      const [row] = await db
        .select()
        .from(lake_derivatives)
        .where(
          and(eq(lake_derivatives.object_id, a.id), eq(lake_derivatives.purpose, "transcript")),
        );
      expect(row).toMatchObject({
        bucket: CURATED,
        key: `text/${a.id}/transcript-20261209T030405.json`,
        made_by: "youtube-transcript.io",
      });
      expect(JSON.parse((await store.getText(CURATED, row.key)) ?? "{}")).toEqual({
        text: "Welcome back",
        segments: [[0, 12, 0, 2.5]],
      });

      // Both now have a layer, so a rerun asks for nothing.
      expect(await transcribePending(opts)).toBe(0);
      expect(asked).toHaveLength(1);
    });
  });

  it("keeps the batches written before the service failed", async () => {
    await withTx(async (db) => {
      const [a, , , , e] = await videos(db);
      for (const v of [a, e])
        await recordReview(db, v.id, { decision: "keep", kind: "match" }, null);

      const fetch = async (
        _ids: string[],
        onBatch: (layers: Map<string, TranscriptLayer>) => Promise<void>,
      ) => {
        await onBatch(new Map([["AAAAAAAAAAA", { text: "Welcome back", segments: [] }]]));
        throw new Error("youtube-transcript.io answered 503");
      };
      const lines: string[] = [];
      const opts = {
        db,
        store,
        fetch,
        curatedBucket: CURATED,
        now: NOW,
        log: (l: string) => lines.push(l),
      };

      expect(await transcribePending(opts)).toBe(1);
      expect(lines.join("\n")).toContain("503");
      const rows = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.purpose, "transcript"));
      expect(rows.map((r) => r.object_id)).toEqual([a.id]);
    });
  });
});
