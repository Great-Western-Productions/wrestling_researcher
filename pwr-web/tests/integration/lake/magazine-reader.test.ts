import { inArray } from "drizzle-orm";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { S3Store } from "@/lake/storage";
import { lake_derivatives, lake_objects } from "@/lib/db/schema/lake";
import { countPages, readPage } from "@/lib/lake/magazines";
import { getOcrMagazine, listOcrMagazines } from "@/lib/queries/magazines";
import { closeTestDb, getTestDb, withTx } from "../../helpers/db";
import { startMinio } from "../../helpers/minio";

const RAW = "pw-raw";
const CURATED = "pw-curated";
const OLD = "text/OBJ/ocr-20261201T000000";
const NEW = "text/OBJ/ocr-20261209T030405";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let minio: StartedTestContainer;
let store: S3Store;
let currentSession: { user: { id: string; email: string } } | null = null;

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => currentSession),
  signIn: vi.fn(),
  signOut: vi.fn(),
  handlers: { GET: vi.fn(), POST: vi.fn() },
}));

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

/** Two Inside Wrestling issues, one Wrestling Revue issue, one PDF with no OCR yet. */
async function seed(db: Tx | ReturnType<typeof getTestDb>) {
  const base = {
    bucket: RAW,
    size_bytes: 6,
    content_type: "application/pdf",
    source_kind: "publication",
    stage: "indexed",
  };
  const [may, june, revue, bare] = await db
    .insert(lake_objects)
    .values([
      {
        ...base,
        key: "publications/inside-wrestling/1969-05/Inside Wrestling - 1969 - May.pdf",
        sha256: "mr-may",
        pages: 3,
        raw_meta: {
          publication: "inside-wrestling",
          issue: "1969-05",
          masthead: "Inside Wrestling",
        },
      },
      {
        ...base,
        key: "publications/inside-wrestling/1969-06/Inside Wrestling - 1969 - June.pdf",
        sha256: "mr-june",
        pages: 2,
        source_title: "Inside Wrestling 1969-06",
      },
      {
        ...base,
        key: "publications/wrestling-revue/1965-01/Wrestling Revue - 1965 - January.pdf",
        sha256: "mr-revue",
        pages: 1,
        raw_meta: { issue: "1965-01" },
      },
      {
        ...base,
        key: "publications/inside-wrestling/1969-07/Inside Wrestling - 1969 - July.pdf",
        sha256: "mr-bare",
        pages: 4,
      },
    ])
    .returning({ id: lake_objects.id });
  const layer = (id: number, stamp: string) => stamp.replace("OBJ", String(id));
  await db.insert(lake_derivatives).values([
    {
      object_id: may.id,
      purpose: "ocr",
      bucket: CURATED,
      key: layer(may.id, OLD),
      made_by: "tesseract",
      made_at: new Date("2026-12-01T00:00:00Z"),
    },
    {
      object_id: may.id,
      purpose: "ocr",
      bucket: CURATED,
      key: layer(may.id, NEW),
      made_by: "tesseract",
      made_at: new Date("2026-12-09T03:04:05Z"),
    },
    {
      object_id: june.id,
      purpose: "ocr",
      bucket: CURATED,
      key: layer(june.id, NEW),
      made_by: "tesseract",
    },
    {
      object_id: revue.id,
      purpose: "ocr",
      bucket: CURATED,
      key: layer(revue.id, NEW),
      made_by: "tesseract",
    },
    // A thumbnail-like derivative that is not a text layer.
    {
      object_id: bare.id,
      purpose: "web",
      bucket: CURATED,
      key: `web/${bare.id}-mr.mp4`,
      made_by: "as-is",
    },
  ]);
  return { may: may.id, june: june.id, revue: revue.id, bare: bare.id };
}

async function putLayer(id: number) {
  const prefix = NEW.replace("OBJ", String(id));
  await store.put(
    CURATED,
    `${prefix}/0001.json`,
    JSON.stringify({
      page: 1,
      width: 1275,
      height: 1650,
      text: "LETTERS\n\nDear Editor",
      words: [],
    }),
    "application/json",
  );
  await store.put(CURATED, `${prefix}/0001.jpg`, JPEG, "image/jpeg");
  await store.put(
    CURATED,
    `${prefix}/0002.json`,
    JSON.stringify({
      page: 2,
      width: 0,
      height: 0,
      text: "",
      words: [],
      unreadable: "pdftoppm exited 1",
    }),
    "application/json",
  );
  await store.put(
    CURATED,
    `${prefix}/0003.json`,
    JSON.stringify({ page: 3, width: 1275, height: 1650, text: "Back cover", words: [] }),
    "application/json",
  );
  await store.put(CURATED, `${prefix}/0003.jpg`, JPEG, "image/jpeg");
  return prefix;
}

beforeAll(async () => {
  const started = await startMinio([RAW, CURATED]);
  minio = started.container;
  store = new S3Store(started.config);
  process.env.PWR_LAKE_S3_ENDPOINT = started.config.endpoint;
  process.env.PWR_LAKE_S3_ACCESS_KEY_ID = started.config.accessKeyId;
  process.env.PWR_LAKE_S3_SECRET_ACCESS_KEY = started.config.secretAccessKey;
}, 180_000);

afterAll(async () => {
  await minio?.stop();
  await closeTestDb();
});

beforeEach(() => {
  currentSession = null;
});

describe("listOcrMagazines", () => {
  it("groups OCR'd magazines by periodical, Inside Wrestling first, oldest issue first", async () => {
    await withTx(async (db) => {
      const ids = await seed(db);
      const groups = await listOcrMagazines(db);
      expect(groups.map((g) => g.periodical)).toEqual(["inside-wrestling", "wrestling-revue"]);
      expect(groups[0].name).toBe("Inside Wrestling");

      const iw = groups[0].issues;
      expect(iw.map((m) => m.id)).toEqual([ids.may, ids.june]);
      expect(iw[0]).toMatchObject({ issue: "May 1969", pages: 3, title: "Inside Wrestling" });
      // No raw_meta: the issue comes from the key's YYYY-MM folder.
      expect(iw[1]).toMatchObject({
        issue: "June 1969",
        pages: 2,
        title: "Inside Wrestling 1969-06",
      });
      // The PDF with no OCR layer is left out.
      expect(groups.flatMap((g) => g.issues).some((m) => m.id === ids.bare)).toBe(false);
    });
  });
});

describe("getOcrMagazine", () => {
  it("returns the newest OCR layer, or null when there is none", async () => {
    await withTx(async (db) => {
      const ids = await seed(db);
      const may = await getOcrMagazine(db, ids.may);
      expect(may).toMatchObject({
        id: ids.may,
        periodical: "inside-wrestling",
        name: "Inside Wrestling",
        issue: "May 1969",
        layerBucket: CURATED,
        layerKey: NEW.replace("OBJ", String(ids.may)),
      });
      expect(await getOcrMagazine(db, ids.bare)).toBeNull();
      expect(await getOcrMagazine(db, 999_999)).toBeNull();
    });
  });
});

describe("readPage and countPages", () => {
  it("reads a page's text, an unreadable page's reason, and counts the layer's pages", async () => {
    const prefix = await putLayer(424_242);
    expect(await countPages(store, CURATED, prefix)).toBe(3);
    expect(await readPage(store, CURATED, prefix, 1)).toMatchObject({
      page: 1,
      text: "LETTERS\n\nDear Editor",
    });
    expect(await readPage(store, CURATED, prefix, 2)).toMatchObject({
      page: 2,
      text: "",
      unreadable: "pdftoppm exited 1",
    });
    expect(await readPage(store, CURATED, prefix, 9)).toBeNull();
  });
});

describe("page routes", () => {
  // The routes read through the app's own connection, so these rows are committed
  // and removed afterwards.
  let ids: Awaited<ReturnType<typeof seed>>;

  beforeAll(async () => {
    ids = await seed(getTestDb());
    await putLayer(ids.may);
  });

  afterAll(async () => {
    const all = [ids.may, ids.june, ids.revue, ids.bare];
    await getTestDb().delete(lake_derivatives).where(inArray(lake_derivatives.object_id, all));
    await getTestDb().delete(lake_objects).where(inArray(lake_objects.id, all));
  });

  async function jpg(id: number | string, n: number | string, query = "") {
    const { GET } = await import("@/app/magazines/[id]/pages/[n]/jpg/route");
    return GET(new Request(`http://localhost/magazines/${id}/pages/${n}/jpg${query}`), {
      params: Promise.resolve({ id: String(id), n: String(n) }),
    });
  }

  async function json(id: number | string, n: number | string) {
    const { GET } = await import("@/app/magazines/[id]/pages/[n]/json/route");
    return GET(new Request(`http://localhost/magazines/${id}/pages/${n}/json`), {
      params: Promise.resolve({ id: String(id), n: String(n) }),
    });
  }

  it("answers 401 to a visitor who is not signed in", async () => {
    expect((await jpg(ids.may, 1)).status).toBe(401);
    expect((await json(ids.may, 1)).status).toBe(401);
  });

  it("streams a page's display JPEG from the newest layer", async () => {
    currentSession = { user: { id: "u1", email: "josh@example.test" } };
    const res = await jpg(ids.may, 1);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(JPEG);
  });

  it("caches a page only when its URL names the current layer", async () => {
    currentSession = { user: { id: "u1", email: "josh@example.test" } };
    const current = await jpg(ids.may, 1, "?layer=ocr-20261209T030405");
    expect(current.headers.get("cache-control")).toBe("private, max-age=86400");
    const stale = await jpg(ids.may, 1, "?layer=ocr-20261201T000000");
    expect(stale.headers.get("cache-control")).toBe("private, no-cache");
    expect((await jpg(ids.may, 1)).headers.get("cache-control")).toBe("private, no-cache");
  });

  it("streams a page's JSON, including an unreadable page's reason", async () => {
    currentSession = { user: { id: "u1", email: "josh@example.test" } };
    const ok = await json(ids.may, 1);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/json");
    expect(await ok.json()).toMatchObject({ page: 1, text: "LETTERS\n\nDear Editor" });

    const bad = await json(ids.may, 2);
    expect(bad.status).toBe(200);
    expect(await bad.json()).toMatchObject({ page: 2, unreadable: "pdftoppm exited 1" });
  });

  it("answers 404 for a missing page, a magazine with no OCR, and a bad number", async () => {
    currentSession = { user: { id: "u1", email: "josh@example.test" } };
    expect((await jpg(ids.may, 2)).status).toBe(404); // unreadable: no JPEG was stored
    expect((await json(ids.may, 99)).status).toBe(404);
    expect((await json(ids.bare, 1)).status).toBe(404);
    expect((await jpg("abc", 1)).status).toBe(404);
    expect((await jpg(ids.may, 0)).status).toBe(404);
  });
});
