import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  lake_objects,
  lake_reviews,
  pending_wrestlers,
  territories,
  video_appearances,
  videos,
  wrestlers,
} from "@/lib/db/schema";
import { recordDecision, recordReview } from "@/lib/db-ops/lake-reviews";
import { promoteKeptVideos } from "@/lib/db-ops/promote-videos";
import { mergeWrestlers } from "@/lib/db-ops/wrestlers";
import { getLakeObject } from "@/lib/queries/lake";
import {
  resolveTerritoryName,
  resolveWrestlerNames,
  searchTerritories,
  searchWrestlers,
} from "@/lib/queries/lake-pickers";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

async function seed(tx: Tx) {
  const [wwa, ma] = await tx
    .insert(territories)
    .values([
      { name: "World Wrestling Association (Indianapolis)", short_name: "WWA" },
      { name: "Mid-Atlantic Championship Wrestling", aliases: "Jim Crockett Promotions" },
    ])
    .returning({ id: territories.id });
  const [bruiser, crusher, graham] = await tx
    .insert(wrestlers)
    .values([
      { primary_ring_name: "Dick the Bruiser", other_ring_names: "The Bruiser" },
      { primary_ring_name: "The Crusher", other_ring_names: "Crusher Lisowski" },
      { primary_ring_name: "Dr. Jerry Graham" },
    ])
    .returning({ id: wrestlers.id });
  const [obj] = await tx
    .insert(lake_objects)
    .values({
      bucket: "pw-raw",
      key: "youtube/AAAAAAAAAAA/a.mp4",
      sha256: "a",
      size_bytes: 10,
      stage: "indexed",
      content_type: "video/mp4",
      source_kind: "youtube",
      source_title: "WWA: Bruiser & Crusher",
    })
    .returning({ id: lake_objects.id });
  return {
    wwa: wwa.id,
    ma: ma.id,
    bruiser: bruiser.id,
    crusher: crusher.id,
    graham: graham.id,
    obj: obj.id,
  };
}

async function reviewWrestlers(tx: Tx, reviewId: number) {
  const rows = await tx.execute<{
    position: number;
    wrestler_id: number | null;
    pending_wrestler_id: number | null;
  }>(sql`
    SELECT position, wrestler_id, pending_wrestler_id
      FROM lake.review_wrestlers WHERE review_id = ${reviewId} ORDER BY position`);
  return rows.map((r) => ({ ...r }));
}

describe("recordReview with picked promotion and wrestlers", () => {
  it("stores the territory id and one row per wrestler, in order", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const reviewId = await recordReview(
        tx,
        ids.obj,
        {
          decision: "keep",
          kind: "match",
          territoryId: ids.wwa,
          wrestlers: [{ wrestlerId: ids.bruiser }, { name: "crusher lisowski" }],
        },
        null,
      );
      const [r] = await tx.select().from(lake_reviews).where(eq(lake_reviews.id, reviewId));
      expect(r.territory_id).toBe(ids.wwa);
      // The names stay in guessed too, for reading the review back.
      expect(r.guessed).toMatchObject({
        promotion: "World Wrestling Association (Indianapolis)",
        wrestlers: ["Dick the Bruiser", "The Crusher"],
      });
      // A typed name that matches one curated wrestler is stored as that wrestler.
      expect(await reviewWrestlers(tx, reviewId)).toEqual([
        { position: 0, wrestler_id: ids.bruiser, pending_wrestler_id: null },
        { position: 1, wrestler_id: ids.crusher, pending_wrestler_id: null },
      ]);
    });
  });

  it("saves a name no curated wrestler matches as a pending wrestler, once", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const input = {
        decision: "keep" as const,
        kind: null,
        wrestlers: [{ name: "Luke Graham" }],
      };
      const first = await recordReview(tx, ids.obj, input, null);
      const second = await recordReview(tx, ids.obj, input, null);

      const pending = await tx.select().from(pending_wrestlers);
      expect(pending).toHaveLength(1);
      expect(pending[0]).toMatchObject({ printed_name: "Luke Graham" });
      expect(pending[0].notes).toContain(`lake object ${ids.obj}`);
      for (const id of [first, second]) {
        expect(await reviewWrestlers(tx, id)).toEqual([
          { position: 0, wrestler_id: null, pending_wrestler_id: pending[0].id },
        ]);
      }
    });
  });

  it("keeps a typed promotion as text when no territory is picked", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const reviewId = await recordReview(
        tx,
        ids.obj,
        { decision: "keep", kind: null, territoryId: null, guessed: { promotion: "IWA" } },
        null,
      );
      const [r] = await tx.select().from(lake_reviews).where(eq(lake_reviews.id, reviewId));
      expect(r.territory_id).toBeNull();
      expect(r.guessed).toMatchObject({ promotion: "IWA" });
    });
  });

  it("carries the picks over when only the decision changes", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(
        tx,
        ids.obj,
        {
          decision: "keep",
          kind: "match",
          territoryId: ids.wwa,
          wrestlers: [{ wrestlerId: ids.bruiser }, { name: "Luke Graham" }],
        },
        null,
      );
      const reviewId = await recordDecision(tx, ids.obj, "drop", null);
      const [r] = await tx.select().from(lake_reviews).where(eq(lake_reviews.id, reviewId));
      expect(r.territory_id).toBe(ids.wwa);
      const rows = await reviewWrestlers(tx, reviewId);
      expect(rows.map((w) => w.wrestler_id)).toEqual([ids.bruiser, null]);
      expect(rows[1].pending_wrestler_id).not.toBeNull();
    });
  });
});

describe("getLakeObject", () => {
  it("returns the review's territory and wrestlers with their names", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(
        tx,
        ids.obj,
        {
          decision: "keep",
          kind: null,
          territoryId: ids.wwa,
          wrestlers: [{ wrestlerId: ids.crusher }, { name: "Luke Graham" }],
        },
        null,
      );
      const o = await getLakeObject(tx, ids.obj);
      expect(o?.review?.territory).toEqual({
        id: ids.wwa,
        name: "World Wrestling Association (Indianapolis)",
      });
      expect(o?.review?.wrestlers).toEqual([
        { wrestlerId: ids.crusher, pendingId: null, name: "The Crusher" },
        { wrestlerId: null, pendingId: expect.any(Number), name: "Luke Graham" },
      ]);
    });
  });

  it("returns empty picks for a review saved as text only", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(
        tx,
        ids.obj,
        { decision: "keep", kind: null, guessed: { promotion: "WWA", wrestlers: ["The Bruiser"] } },
        null,
      );
      const o = await getLakeObject(tx, ids.obj);
      expect(o?.review?.territory).toBeNull();
      expect(o?.review?.wrestlers).toEqual([]);
    });
  });
});

describe("picker searches", () => {
  it("finds wrestlers by ring name or other ring names, prefix matches first", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const hits = await searchWrestlers(tx, "graham");
      expect(hits.map((h) => h.id)).toEqual([ids.graham]);
      const crusher = await searchWrestlers(tx, "lisow");
      expect(crusher).toEqual([
        { id: ids.crusher, label: "The Crusher", detail: "Crusher Lisowski" },
      ]);
      const the = await searchWrestlers(tx, "the");
      expect(the[0].id).toBe(ids.crusher);
      expect(await searchWrestlers(tx, " ")).toEqual([]);
    });
  });

  it("finds territories by name, short name or aliases", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      expect((await searchTerritories(tx, "wwa")).map((h) => h.id)).toEqual([ids.wwa]);
      expect((await searchTerritories(tx, "crockett")).map((h) => h.id)).toEqual([ids.ma]);
    });
  });

  it("resolves typed names without writing anything", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      expect(await resolveWrestlerNames(tx, ["the bruiser", "Luke Graham"])).toEqual([
        { wrestlerId: ids.bruiser, name: "Dick the Bruiser" },
        { wrestlerId: null, name: "Luke Graham" },
      ]);
      expect(await resolveTerritoryName(tx, "wwa")).toEqual({
        id: ids.wwa,
        name: "World Wrestling Association (Indianapolis)",
      });
      expect(await resolveTerritoryName(tx, "IWA")).toBeNull();
      expect(await tx.select().from(pending_wrestlers)).toEqual([]);
    });
  });
});

describe("promoteKeptVideos with picked ids", () => {
  it("uses the review's territory and wrestlers, and a pending name once resolved", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await recordReview(
        tx,
        ids.obj,
        {
          decision: "keep",
          kind: "match",
          territoryId: ids.ma,
          wrestlers: [
            { wrestlerId: ids.bruiser },
            { name: "Luke Graham" },
            { name: "Jim Grabmire" },
          ],
        },
        null,
      );
      await tx
        .update(pending_wrestlers)
        .set({ resolved_wrestler_id: ids.graham })
        .where(eq(pending_wrestlers.printed_name, "Luke Graham"));

      const report = await promoteKeptVideos(tx, { apply: true, by: null });
      expect(report.plans[0]).toMatchObject({
        territoryId: ids.ma,
        wrestlerIds: [ids.bruiser, ids.graham],
        unmatchedWrestlers: ["Jim Grabmire"],
        ambiguousWrestlers: [],
      });
      const [v] = await tx.select().from(videos).where(eq(videos.lake_object_id, ids.obj));
      expect(v.territory_id).toBe(ids.ma);
      const apps = await tx
        .select()
        .from(video_appearances)
        .where(eq(video_appearances.video_id, v.id));
      expect(apps.map((a) => a.wrestler_id).sort()).toEqual([ids.bruiser, ids.graham].sort());
      expect(await tx.select().from(pending_wrestlers)).toHaveLength(2);
    });
  });
});

describe("mergeWrestlers", () => {
  it("repoints review picks to the surviving wrestler", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      const reviewId = await recordReview(
        tx,
        ids.obj,
        { decision: "keep", kind: null, wrestlers: [{ wrestlerId: ids.crusher }] },
        null,
      );
      await mergeWrestlers(tx, ids.bruiser, ids.crusher);
      expect((await reviewWrestlers(tx, reviewId))[0].wrestler_id).toBe(ids.bruiser);
    });
  });
});
