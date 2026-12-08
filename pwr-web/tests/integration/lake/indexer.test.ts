import { writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countIndexed, type IndexerTools, indexBucket } from "@/lake/indexer";
import { S3Store } from "@/lake/storage";
import { lake_objects } from "@/lib/db/schema/lake";
import { closeTestDb, withTx } from "../../helpers/db";
import { startMinio } from "../../helpers/minio";

const RAW = "pw-raw";
const CURATED = "pw-curated";
const DUPS = "pw-raw-dups";
const FLAKY = "pw-raw-flaky";
const DASH = "—";

let minio: StartedTestContainer;
let store: S3Store;

const fetched: string[] = [];
const tools: IndexerTools = {
  probeVideo: async () => ({
    durationS: 60,
    width: 640,
    height: 480,
    videoCodec: "h264",
    audioCodec: "aac",
  }),
  probePdf: async () => ({ pages: 68 }),
  thumbVideo: async (_f, _d, out) => writeFile(out, "jpeg"),
  thumbPdf: async (_f, out) => writeFile(out, "jpeg"),
  fetchYoutubeInfo: async (id) => {
    fetched.push(id);
    if (id === "CCCCCCCCCCC") return { ok: false, gone: true, error: "ERROR: Video unavailable" };
    return {
      ok: true,
      info: {
        id,
        title: `Fetched ${id}`,
        channel: "Vault",
        upload_date: "20140312",
        formats: [{ big: true }],
      },
    };
  },
};

beforeAll(async () => {
  const started = await startMinio([RAW, CURATED, DUPS, FLAKY]);
  minio = started.container;
  store = new S3Store(started.config);

  const put = (key: string, body: string, type = "application/octet-stream") =>
    store.put(RAW, key, body, type);
  await put("youtube/AAAAAAAAAAA/AAAAAAAAAAA.mkv", "video-a");
  await put(
    "youtube/AAAAAAAAAAA/AAAAAAAAAAA.info.json",
    JSON.stringify({
      id: "AAAAAAAAAAA",
      title: "Bruiser vs Crusher",
      channel: "Indy Vault",
      upload_date: "20100101",
    }),
  );
  await put(`drive/WRESTLING_ARCHIVE/downloads/BBBBBBBBBBB ${DASH} Title B.mp4`, "video-b");
  await put(`drive/WRESTLING_ARCHIVE/downloads/CCCCCCCCCCC ${DASH} Gone.mp4`, "video-c");
  await put("drive/WRESTLING_ARCHIVE/restored/copy of a.mp4", "video-a");
  await put("youtube/BBBBBBBBBBB/BBBBBBBBBBB.webm", "video-b-second-download");
  await put("publications/inside-wrestling/1969-05/Inside Wrestling - 1969 - May.pdf", "%PDF-fake");
  await put(
    "publications/inside-wrestling/1969-05/issue.json",
    JSON.stringify({
      publication: "inside-wrestling",
      issue: "1969-05",
      title: "Inside Wrestling 1969-05",
      pages: null,
    }),
  );
}, 180_000);

afterAll(async () => {
  await minio?.stop();
  await closeTestDb();
});

describe("indexBucket", () => {
  it("catalogs every raw key once, with metadata, thumbnails and duplicates", async () => {
    await withTx(async (db) => {
      const first = await indexBucket({ db, store, tools, rawBucket: RAW, curatedBucket: CURATED });
      expect(first.failed).toBe(0);

      // B had no info.json, so its metadata was fetched once and stored in raw.
      expect(fetched.sort()).toEqual(["BBBBBBBBBBB", "CCCCCCCCCCC"]);
      expect(await store.getText(RAW, "youtube/BBBBBBBBBBB/info.json")).toContain(
        "Fetched BBBBBBBBBBB",
      );

      // The catalog matches the bucket listing, fetched info.json included.
      const listing: string[] = [];
      for await (const o of store.list(RAW)) listing.push(o.key);
      expect(listing).toHaveLength(9);
      expect(await countIndexed(db, RAW)).toBe(listing.length);
      expect(first.listed).toBe(listing.length);

      const rows = await db.select().from(lake_objects).where(eq(lake_objects.bucket, RAW));
      const byKey = new Map(rows.map((r) => [r.key, r]));

      const a = byKey.get("youtube/AAAAAAAAAAA/AAAAAAAAAAA.mkv");
      expect(a).toMatchObject({
        source_kind: "youtube",
        youtube_id: "AAAAAAAAAAA",
        source_title: "Bruiser vs Crusher",
        source_channel: "Indy Vault",
        source_published_at: "2010-01-01",
        duration_s: 60,
        video_codec: "h264",
        content_type: "video/x-matroska",
        source_available: null,
        stage: "indexed",
      });
      expect(a?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(a?.thumbnail_key).toBe(`thumbs/${a?.id}.jpg`);
      expect(await store.getText(CURATED, `thumbs/${a?.id}.jpg`)).toBe("jpeg");

      const b = byKey.get(`drive/WRESTLING_ARCHIVE/downloads/BBBBBBBBBBB ${DASH} Title B.mp4`);
      expect(b).toMatchObject({
        source_kind: "drive",
        youtube_id: "BBBBBBBBBBB",
        source_title: "Fetched BBBBBBBBBBB",
        filed_under: "WRESTLING_ARCHIVE/downloads",
        source_available: true,
      });
      expect(b?.source_checked_at).not.toBeNull();
      expect(b?.raw_meta).not.toHaveProperty("formats");

      const c = byKey.get(`drive/WRESTLING_ARCHIVE/downloads/CCCCCCCCCCC ${DASH} Gone.mp4`);
      expect(c).toMatchObject({ source_available: false, source_title: "Gone" });

      // Same bytes as A: a duplicate by hash. The listing is alphabetical, so
      // the Drive copy is indexed first and A points at it.
      const copy = byKey.get("drive/WRESTLING_ARCHIVE/restored/copy of a.mp4");
      expect(copy?.duplicate_of).toBeNull();
      expect(a?.duplicate_of).toBe(copy?.id);
      // Same YouTube id as B, different bytes: a second download.
      expect(byKey.get("youtube/BBBBBBBBBBB/BBBBBBBBBBB.webm")?.duplicate_of).toBe(b?.id);
      expect(b?.duplicate_of).toBeNull();

      const pdf = byKey.get(
        "publications/inside-wrestling/1969-05/Inside Wrestling - 1969 - May.pdf",
      );
      expect(pdf).toMatchObject({
        source_kind: "publication",
        source_id: "inside-wrestling/1969-05",
        source_title: "Inside Wrestling 1969-05",
        pages: 68,
      });
      expect(pdf?.thumbnail_key).not.toBeNull();

      const sidecar = byKey.get("publications/inside-wrestling/1969-05/issue.json");
      expect(sidecar).toMatchObject({
        content_type: "application/json",
        thumbnail_key: null,
        youtube_id: null,
      });

      // A re-run indexes nothing twice and fetches nothing again.
      const second = await indexBucket({
        db,
        store,
        tools,
        rawBucket: RAW,
        curatedBucket: CURATED,
      });
      expect(second.indexed).toBe(0);
      expect(fetched).toHaveLength(2);
      expect(await countIndexed(db, RAW)).toBe(listing.length);
    });
  });

  it("stops at the limit and carries on next run", async () => {
    await withTx(async (db) => {
      const first = await indexBucket({
        db,
        store,
        tools,
        rawBucket: RAW,
        curatedBucket: CURATED,
        limit: 3,
      });
      expect(first.indexed).toBe(3);
      const second = await indexBucket({
        db,
        store,
        tools,
        rawBucket: RAW,
        curatedBucket: CURATED,
      });
      expect(await countIndexed(db, RAW)).toBe(first.indexed + second.indexed);
    });
  });

  it("links a copy to the original when its bytes match an earlier duplicate", async () => {
    const put = (key: string, body: string) =>
      store.put(DUPS, key, body, "application/octet-stream");
    // A and B are the same YouTube video with different bytes; C has B's bytes
    // and no YouTube id. The listing order indexes A, then B, then C.
    await put(`drive/WRESTLING_ARCHIVE/downloads/DDDDDDDDDDD ${DASH} A.mp4`, "bytes-one");
    await put(`drive/WRESTLING_ARCHIVE/downloads/DDDDDDDDDDD ${DASH} B.mp4`, "bytes-two");
    await put("drive/WRESTLING_ARCHIVE/restored/c.mp4", "bytes-two");

    await withTx(async (db) => {
      await indexBucket({ db, store, tools, rawBucket: DUPS, curatedBucket: CURATED });
      const rows = await db.select().from(lake_objects).where(eq(lake_objects.bucket, DUPS));
      const byKey = new Map(rows.map((r) => [r.key, r]));
      const a = byKey.get(`drive/WRESTLING_ARCHIVE/downloads/DDDDDDDDDDD ${DASH} A.mp4`);
      const b = byKey.get(`drive/WRESTLING_ARCHIVE/downloads/DDDDDDDDDDD ${DASH} B.mp4`);
      const c = byKey.get("drive/WRESTLING_ARCHIVE/restored/c.mp4");
      expect(a?.duplicate_of).toBeNull();
      expect(b?.duplicate_of).toBe(a?.id);
      expect(c?.duplicate_of).toBe(a?.id);
    });
  });

  it("retries metadata after a failure that does not mean the video is gone", async () => {
    await store.put(
      FLAKY,
      `drive/WRESTLING_ARCHIVE/downloads/EEEEEEEEEEE ${DASH} Flaky.mp4`,
      "video-e",
      "application/octet-stream",
    );
    let online = false;
    const flaky: IndexerTools = {
      ...tools,
      fetchYoutubeInfo: async (id) =>
        online
          ? { ok: true, info: { id, title: `Fetched ${id}`, channel: "Vault" } }
          : { ok: false, gone: false, error: "Unable to download webpage: timed out" },
    };

    await withTx(async (db) => {
      const opts = { db, store, tools: flaky, rawBucket: FLAKY, curatedBucket: CURATED };
      await indexBucket(opts);
      const [down] = await db.select().from(lake_objects).where(eq(lake_objects.bucket, FLAKY));
      expect(down.source_available).toBeNull();
      expect(down.source_checked_at).not.toBeNull();

      online = true;
      const again = await indexBucket(opts);
      expect(again.failed).toBe(0);
      const rows = await db.select().from(lake_objects).where(eq(lake_objects.bucket, FLAKY));
      const byKey = new Map(rows.map((r) => [r.key, r]));
      expect(byKey.get(down.key)).toMatchObject({
        source_available: true,
        source_title: "Fetched EEEEEEEEEEE",
        source_channel: "Vault",
      });
      expect(byKey.get(down.key)?.raw_meta).not.toHaveProperty("fetch_error");
      // The fetched info.json lands in raw and in the catalog, as on a first pass.
      expect(byKey.has("youtube/EEEEEEEEEEE/info.json")).toBe(true);

      // Once known, the source is not fetched a third time.
      online = false;
      await indexBucket(opts);
      const [after] = await db.select().from(lake_objects).where(eq(lake_objects.key, down.key));
      expect(after.source_available).toBe(true);
    });
  });
});
