import { writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type VideoTools, webPending } from "@/lake/steps/video-web";
import { S3Store } from "@/lake/storage";
import { lake_derivatives, lake_objects, lake_reviews } from "@/lib/db/schema/lake";
import { videos as videoRows } from "@/lib/db/schema/videos";
import { closeTestDb, withTx } from "../../helpers/db";
import { startMinio } from "../../helpers/minio";

const RAW = "pw-raw";
const CURATED = "pw-curated";

let minio: StartedTestContainer;
let store: S3Store;

beforeAll(async () => {
  const started = await startMinio([RAW, CURATED]);
  minio = started.container;
  store = new S3Store(started.config);
  await store.put(RAW, "youtube/a/a.mkv", "MKV", "video/x-matroska");
  await store.put(RAW, "youtube/b/b.mp4", "MP4", "video/mp4");
  await store.put(RAW, "youtube/c/c.mkv", "MKV-C", "video/x-matroska");
}, 180_000);

afterAll(async () => {
  await minio?.stop();
  await closeTestDb();
});

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

function fakeTools(): VideoTools & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    transcode: async (_src, out) => {
      calls.push("transcode");
      await writeFile(out, "WEB");
    },
    cut: async (_src, start, end, out) => {
      calls.push(`cut ${start}-${end}`);
      await writeFile(out, `CLIP ${start}-${end}`);
    },
  };
}

async function videos(tx: Tx) {
  const base = { bucket: RAW, size_bytes: 3, source_kind: "youtube", stage: "indexed" };
  const [a, b, c] = await tx
    .insert(lake_objects)
    .values([
      {
        ...base,
        key: "youtube/a/a.mkv",
        sha256: "a",
        content_type: "video/x-matroska",
        video_codec: "h264",
        audio_codec: "opus",
      },
      {
        ...base,
        key: "youtube/b/b.mp4",
        sha256: "b",
        content_type: "video/mp4",
        video_codec: "h264",
        audio_codec: "aac",
      },
      {
        ...base,
        key: "youtube/c/c.mkv",
        sha256: "c",
        content_type: "video/x-matroska",
        video_codec: "vp9",
        audio_codec: "opus",
      },
    ])
    .returning({ id: lake_objects.id });
  // a and b are kept, a with two matches marked; c was dropped.
  await tx.insert(lake_reviews).values([
    {
      object_id: a.id,
      decision: "keep",
      guessed: {
        matches: [
          { start_s: 30, end_s: 90, title: "Bruiser vs Crusher" },
          { start_s: 120, end_s: 300, title: "Graham vs Vachon" },
        ],
      },
    },
    { object_id: b.id, decision: "keep" },
    { object_id: c.id, decision: "drop" },
  ]);
  return { a, b, c };
}

describe("webPending", () => {
  it("makes a browser copy of each kept video and cuts its matches, once", async () => {
    await withTx(async (db) => {
      const { a, b, c } = await videos(db);
      const tools = fakeTools();
      const opts = { db, store, tools, curatedBucket: CURATED };

      expect(await webPending(opts)).toBe(2);
      expect(await webPending(opts)).toBe(0);

      const rows = await db.select().from(lake_derivatives);
      const web = rows.filter((r) => r.purpose === "web");
      // The mkv is converted; the mp4 already plays in a browser and is used as it is.
      expect(web.find((r) => r.object_id === a.id)).toMatchObject({
        bucket: CURATED,
        key: `web/${a.id}.mp4`,
        made_by: "ffmpeg",
      });
      expect(web.find((r) => r.object_id === b.id)).toMatchObject({
        bucket: RAW,
        key: "youtube/b/b.mp4",
        made_by: "as-is",
      });
      expect(rows.some((r) => r.object_id === c.id)).toBe(false);
      expect(await store.getText(CURATED, `web/${a.id}.mp4`)).toBe("WEB");

      const clips = rows
        .filter((r) => r.purpose === "match")
        .map((r) => r.key)
        .sort();
      expect(clips).toEqual([`matches/${a.id}/0030-0090.mp4`, `matches/${a.id}/0120-0300.mp4`]);
      expect(await store.getText(CURATED, `matches/${a.id}/0120-0300.mp4`)).toBe("CLIP 120-300");
      expect(tools.calls.filter((c) => c === "transcode")).toHaveLength(1);
      expect(tools.calls.filter((c) => c.startsWith("cut"))).toHaveLength(2);
    });
  });

  it("gives an already promoted video its web copy", async () => {
    await withTx(async (db) => {
      const { a, b } = await videos(db);
      await db.insert(videoRows).values([
        { lake_object_id: a.id, title: "A" },
        { lake_object_id: b.id, title: "B" },
      ]);
      await webPending({ db, store, tools: fakeTools(), curatedBucket: CURATED });
      const rows = await db.select().from(videoRows);
      expect(rows.find((r) => r.lake_object_id === a.id)).toMatchObject({
        web_bucket: CURATED,
        web_key: `web/${a.id}.mp4`,
      });
      expect(rows.find((r) => r.lake_object_id === b.id)).toMatchObject({
        web_bucket: RAW,
        web_key: "youtube/b/b.mp4",
      });
    });
  });

  it("cuts a match added after the copy was made", async () => {
    await withTx(async (db) => {
      const { b } = await videos(db);
      const tools = fakeTools();
      const opts = { db, store, tools, curatedBucket: CURATED };
      await webPending(opts);

      await db.insert(lake_reviews).values({
        object_id: b.id,
        decision: "keep",
        guessed: { matches: [{ start_s: 5, end_s: 65, title: "Opener" }] },
      });
      expect(await webPending(opts)).toBe(1);
      const clips = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.object_id, b.id));
      expect(clips.map((r) => r.key)).toContain(`matches/${b.id}/0005-0065.mp4`);
    });
  });

  it("logs a video that fails and carries on with the next", async () => {
    await withTx(async (db) => {
      const { a, b } = await videos(db);
      const tools = fakeTools();
      tools.transcode = async () => {
        throw new Error("ffmpeg exited 1");
      };
      const lines: string[] = [];
      const done = await webPending({
        db,
        store,
        tools,
        curatedBucket: CURATED,
        log: (l) => lines.push(l),
      });
      expect(done).toBe(1);
      expect(lines.join("\n")).toContain(`object ${a.id}`);
      const web = await db
        .select()
        .from(lake_derivatives)
        .where(eq(lake_derivatives.purpose, "web"));
      expect(web.map((r) => r.object_id)).toEqual([b.id]);
    });
  });
});
