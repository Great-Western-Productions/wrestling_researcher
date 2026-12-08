import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { guessPending } from "@/lake/guess";
import { lake_objects, lake_reviews } from "@/lib/db/schema";
import { recordDecision, recordReview } from "@/lib/db-ops/lake-reviews";
import { deletionList, getLakeObject, listLakeVideos } from "@/lib/queries/lake";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

async function seed(tx: Tx) {
  const base = { bucket: "pw-raw", size_bytes: 10, stage: "indexed" };
  const [a, b, dup, pdf] = await tx
    .insert(lake_objects)
    .values([
      {
        ...base,
        key: "youtube/AAAAAAAAAAA/a.mkv",
        sha256: "a",
        content_type: "video/x-matroska",
        source_kind: "youtube",
        youtube_id: "AAAAAAAAAAA",
        source_title: "WWA Wrestling 1975",
        source_channel: "Indy Vault",
        duration_s: 1800,
        thumbnail_key: "thumbs/1.jpg",
      },
      {
        ...base,
        key: "drive/W/downloads/b.mp4",
        sha256: "b",
        content_type: "video/mp4",
        source_kind: "drive",
        source_title: "Book promo",
        source_channel: "Publisher",
      },
      {
        ...base,
        key: "drive/W/restored/a-copy.mp4",
        sha256: "a",
        content_type: "video/mp4",
        source_kind: "drive",
        source_title: "WWA Wrestling 1975 copy",
      },
      {
        ...base,
        key: "publications/x/1969-05/x.pdf",
        sha256: "p",
        content_type: "application/pdf",
        source_kind: "publication",
      },
    ])
    .returning({ id: lake_objects.id });
  await tx.update(lake_objects).set({ duplicate_of: a.id }).where(eqId(dup.id));
  return { a: a.id, b: b.id, dup: dup.id, pdf: pdf.id };
}

function eqId(id: number) {
  return eq(lake_objects.id, id);
}

describe("listLakeVideos", () => {
  it("lists videos that are not duplicates, newest decision first, with filters", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const all = await listLakeVideos(tx, {});
      expect(all.rows.map((r) => r.id).sort()).toEqual([ids.a, ids.b].sort());
      expect(all.counts).toEqual({ undecided: 2, keep: 0, drop: 0, not_wrestling: 0 });

      expect((await listLakeVideos(tx, { duplicates: true })).total).toBe(3);
      expect((await listLakeVideos(tx, { q: "promo" })).rows.map((r) => r.id)).toEqual([ids.b]);
      expect((await listLakeVideos(tx, { channel: "Indy Vault" })).rows.map((r) => r.id)).toEqual([
        ids.a,
      ]);
      expect((await listLakeVideos(tx, { source: "drive" })).rows.map((r) => r.id)).toEqual([
        ids.b,
      ]);

      await recordReview(tx, ids.b, { decision: "not_wrestling", kind: null }, null);
      await recordReview(tx, ids.a, { decision: "drop", kind: "full_show" }, null);
      await recordReview(tx, ids.a, { decision: "keep", kind: "full_show" }, null);

      const after = await listLakeVideos(tx, {});
      expect(after.counts).toEqual({ undecided: 0, keep: 1, drop: 0, not_wrestling: 1 });
      const keep = await listLakeVideos(tx, { decision: "keep" });
      expect(keep.rows.map((r) => [r.id, r.decision, r.kind])).toEqual([
        [ids.a, "keep", "full_show"],
      ]);
      expect((await listLakeVideos(tx, { decision: "undecided" })).total).toBe(0);
      expect((await listLakeVideos(tx, { kind: "full_show" })).rows.map((r) => r.id)).toEqual([
        ids.a,
      ]);
    });
  });
});

describe("recordReview", () => {
  it("keeps every decision, moves the stage, and stores guesses and match times", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(
        tx,
        ids.a,
        {
          decision: "keep",
          kind: "full_show",
          notes: "good copy",
          guessed: { promotion: "WWA", date: "1975-03", wrestlers: ["Dick the Bruiser"] },
          matches: [{ start_s: 750, end_s: 1185, title: "Bruiser vs Crusher" }],
        },
        null,
      );
      const obj = await getLakeObject(tx, ids.a);
      expect(obj?.stage).toBe("reviewed");
      expect(obj?.review).toMatchObject({
        decision: "keep",
        kind: "full_show",
        notes: "good copy",
        guessed: {
          promotion: "WWA",
          date: "1975-03",
          wrestlers: ["Dick the Bruiser"],
          matches: [{ start_s: 750, end_s: 1185, title: "Bruiser vs Crusher" }],
        },
      });
      expect(obj?.duplicates.map((d) => d.id)).toEqual([ids.dup]);

      await recordReview(tx, ids.a, { decision: "drop", kind: null }, null);
      expect((await getLakeObject(tx, ids.a))?.stage).toBe("dropped");
      const reviews = await tx.select().from(lake_reviews);
      expect(reviews).toHaveLength(2);
    });
  });

  it("keeps the latest kind, notes, guesses and match times when only the decision changes", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const full = {
        kind: "full_show" as const,
        notes: "good copy",
        guessed: { promotion: "WWA", date: "1975-03", wrestlers: ["Dick the Bruiser"] },
        matches: [{ start_s: 750, end_s: 1185, title: "Bruiser vs Crusher" }],
      };
      await recordReview(tx, ids.a, { decision: "keep", ...full }, null);
      const kept = (await getLakeObject(tx, ids.a))?.review;

      await recordDecision(tx, ids.a, "drop", null);
      let obj = await getLakeObject(tx, ids.a);
      expect(obj?.stage).toBe("dropped");
      expect(obj?.review).toMatchObject({
        decision: "drop",
        kind: kept?.kind,
        notes: kept?.notes,
        guessed: kept?.guessed,
      });

      // Not wrestling sets that kind; a later keep does not carry it over.
      await recordDecision(tx, ids.a, "not_wrestling", null);
      obj = await getLakeObject(tx, ids.a);
      expect(obj?.review).toMatchObject({ kind: "not_wrestling", notes: "good copy" });
      await recordDecision(tx, ids.a, "keep", null);
      obj = await getLakeObject(tx, ids.a);
      expect(obj?.review).toMatchObject({ decision: "keep", kind: null, guessed: kept?.guessed });

      // With no earlier decision there is nothing to keep, and the machine
      // guess stays a guess.
      await guessPending(tx);
      await recordDecision(tx, ids.b, "keep", null);
      expect((await getLakeObject(tx, ids.b))?.review).toMatchObject({
        decision: "keep",
        kind: null,
        notes: null,
        guessed: null,
      });
    });
  });

  it("refuses an object that does not exist", async () => {
    await withTx(async (tx) => {
      await expect(
        recordReview(tx, 999_999, { decision: "keep", kind: null }, null),
      ).rejects.toThrow();
    });
  });
});

describe("deletionList", () => {
  it("lists objects whose latest decision is drop, with their duplicates", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(tx, ids.b, { decision: "drop", kind: null }, null);
      await recordReview(tx, ids.a, { decision: "drop", kind: null }, null);
      await recordReview(tx, ids.a, { decision: "keep", kind: null }, null);
      const list = await deletionList(tx);
      expect(list.map((r) => r.key)).toEqual(["drive/W/downloads/b.mp4"]);
      expect(list[0].size_bytes).toBe(10);
    });
  });
});

describe("guessPending", () => {
  it("writes one machine guess per video, which is not a decision", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await tx.execute(
        sql`INSERT INTO territories (name, short_name) VALUES ('World Wrestling Association (Indianapolis)', 'WWA')`,
      );
      await tx.execute(sql`INSERT INTO wrestlers (primary_ring_name) VALUES ('Dick the Bruiser')`);
      await tx
        .update(lake_objects)
        .set({ source_title: "WWA: Dick the Bruiser vs Crusher, March 1975" })
        .where(eqId(ids.a));

      expect(await guessPending(tx)).toBe(2); // a and b; the duplicate and the PDF are skipped
      expect(await guessPending(tx)).toBe(0);

      const a = await getLakeObject(tx, ids.a);
      expect(a?.review).toBeNull();
      expect(a?.machine).toEqual({
        kind: "match",
        guessed: {
          promotion: "World Wrestling Association (Indianapolis)",
          date: "1975-03",
          wrestlers: ["Dick the Bruiser"],
        },
      });

      const list = await listLakeVideos(tx, {});
      expect(list.counts.undecided).toBe(2);
      const rowA = list.rows.find((r) => r.id === ids.a);
      expect(rowA?.guessed_kind).toBe("match");
      expect(rowA?.decision).toBeNull();
      expect(rowA?.duplicates).toEqual([{ id: ids.dup, key: "drive/W/restored/a-copy.mp4" }]);
      expect((await listLakeVideos(tx, { kind: "match" })).rows.map((r) => r.id)).toContain(ids.a);
    });
  });
});
