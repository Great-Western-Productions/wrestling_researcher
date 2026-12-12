import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { S3Store } from "@/lake/storage";
import { auth_user } from "@/lib/db/schema";
import { lake_derivatives, lake_facts, lake_objects } from "@/lib/db/schema/lake";
import { listFacts, saveFact } from "@/lib/db-ops/facts";
import { closeTestDb, withTx } from "../../helpers/db";
import { startMinio } from "../../helpers/minio";

const CURATED = "pw-curated";
let minio: StartedTestContainer;
let store: S3Store;

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

// "Bruno won\nthe belt" : Bruno 0-5, won 6-9, the 10-13, belt 14-18
const PAGE = {
  page: 1,
  width: 100,
  height: 100,
  text: "Bruno won\nthe belt",
  words: [
    [0, 5, 10, 10, 60, 30],
    [6, 9, 70, 10, 100, 30],
    [10, 13, 10, 40, 40, 60],
    [14, 18, 50, 40, 90, 60],
  ],
};

async function seed(db: Tx, tag: string) {
  const [o] = await db
    .insert(lake_objects)
    .values({
      bucket: "pw-raw",
      key: `publications/inside-wrestling/1969-05/facts-${tag}.pdf`,
      sha256: `facts-${tag}`,
      size_bytes: 1,
      content_type: "application/pdf",
      source_kind: "publication",
      stage: "indexed",
    })
    .returning({ id: lake_objects.id });
  const prefix = `text/${o.id}/ocr-20261209T030405`;
  const [d] = await db
    .insert(lake_derivatives)
    .values({ object_id: o.id, purpose: "ocr", bucket: CURATED, key: prefix, made_by: "tesseract" })
    .returning({ id: lake_derivatives.id });
  await store.put(CURATED, `${prefix}/0001.json`, JSON.stringify(PAGE), "application/json");
  await store.put(
    CURATED,
    `${prefix}/0002.json`,
    JSON.stringify({ page: 2, width: 0, height: 0, text: "", words: [], unreadable: "bad" }),
    "application/json",
  );
  const [u] = await db
    .insert(auth_user)
    .values({ email: `facts-${tag}@example.test`, name: "Josh" })
    .returning({ id: auth_user.id });
  return { objectId: o.id, layerId: d.id, userId: u.id };
}

beforeAll(async () => {
  const started = await startMinio([CURATED]);
  minio = started.container;
  store = new S3Store(started.config);
}, 180_000);

afterAll(async () => {
  await minio?.stop();
  await closeTestDb();
});

describe("saveFact", () => {
  it("saves a passage snapped to whole words, with the note and who saved it", async () => {
    await withTx(async (db) => {
      const s = await seed(db, "save");
      const r = await saveFact(db, store, {
        objectId: s.objectId,
        page: 1,
        start: 7,
        end: 12,
        quote: "won\nthe",
        note: "Title change in Pittsburgh",
        createdBy: s.userId,
      });
      expect(r).toMatchObject({ ok: true });

      const rows = await db.select().from(lake_facts);
      const mine = rows.filter((f) => f.object_id === s.objectId);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        derivative_id: s.layerId,
        page: 1,
        start: 6,
        end: 13,
        quote: "won\nthe",
        note: "Title change in Pittsburgh",
        created_by: s.userId,
      });
    });
  });

  it("refuses a quote that differs from the page text at the range", async () => {
    await withTx(async (db) => {
      const s = await seed(db, "mismatch");
      const r = await saveFact(db, store, {
        objectId: s.objectId,
        page: 1,
        start: 6,
        end: 13,
        quote: "lost the",
        note: null,
        createdBy: s.userId,
      });
      expect(r.ok).toBe(false);
      expect(await listFacts(db, s.objectId, 1)).toEqual([]);
    });
  });

  it("refuses a selection with no words, an unreadable page and a missing page", async () => {
    await withTx(async (db) => {
      const s = await seed(db, "refuse");
      const base = { objectId: s.objectId, note: null, createdBy: s.userId };
      expect(
        await saveFact(db, store, { ...base, page: 1, start: 9, end: 10, quote: "\n" }),
      ).toMatchObject({
        ok: false,
      });
      expect(
        await saveFact(db, store, { ...base, page: 2, start: 0, end: 1, quote: "" }),
      ).toMatchObject({
        ok: false,
      });
      expect(
        await saveFact(db, store, { ...base, page: 9, start: 0, end: 5, quote: "Bruno" }),
      ).toMatchObject({
        ok: false,
      });
      expect(
        await saveFact(db, store, {
          ...base,
          objectId: 0,
          page: 1,
          start: 0,
          end: 5,
          quote: "Bruno",
        }),
      ).toMatchObject({
        ok: false,
      });
    });
  });
});

describe("listFacts", () => {
  it("lists a page's facts in text order with who saved them", async () => {
    await withTx(async (db) => {
      const s = await seed(db, "list");
      const base = { objectId: s.objectId, page: 1, createdBy: s.userId };
      await saveFact(db, store, { ...base, start: 14, end: 18, quote: "belt", note: "second" });
      await saveFact(db, store, { ...base, start: 0, end: 5, quote: "Bruno", note: "first" });
      const facts = await listFacts(db, s.objectId, 1);
      expect(facts.map((f) => f.note)).toEqual(["first", "second"]);
      expect(facts[0]).toMatchObject({
        start: 0,
        end: 5,
        quote: "Bruno",
        layerId: s.layerId,
        savedBy: "Josh",
      });
      expect(await listFacts(db, s.objectId, 2)).toEqual([]);
    });
  });
});
