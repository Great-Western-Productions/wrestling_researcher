import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { guessPending } from "@/lake/guess";
import {
  lake_derivatives,
  lake_objects,
  lake_promotions,
  pending_wrestlers,
  territories,
  video_appearances,
  videos,
  wrestlers,
} from "@/lib/db/schema";
import { recordReview } from "@/lib/db-ops/lake-reviews";
import { promoteKeptVideos } from "@/lib/db-ops/promote-videos";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

async function seed(tx: Tx) {
  const [wwa] = await tx
    .insert(territories)
    .values({ name: "World Wrestling Association (Indianapolis)", short_name: "WWA" })
    .returning({ id: territories.id });
  const [bruiser, crusher] = await tx
    .insert(wrestlers)
    .values([
      { primary_ring_name: "Dick the Bruiser", other_ring_names: "The Bruiser" },
      { primary_ring_name: "The Crusher", other_ring_names: "Crusher Lisowski" },
    ])
    .returning({ id: wrestlers.id });
  const base = { bucket: "pw-raw", size_bytes: 10, stage: "indexed", content_type: "video/mp4" };
  const [kept, quick, dropped, undecided] = await tx
    .insert(lake_objects)
    .values([
      {
        ...base,
        key: "youtube/AAAAAAAAAAA/a.mp4",
        sha256: "a",
        source_kind: "youtube",
        youtube_id: "AAAAAAAAAAA",
        source_title: "WWA: Bruiser & Crusher vs the Blackjacks",
        source_channel: "Indy Vault",
        source_url: "https://www.youtube.com/watch?v=AAAAAAAAAAA",
        duration_s: 840,
      },
      {
        ...base,
        key: "drive/W/downloads/b.mp4",
        sha256: "b",
        source_kind: "drive",
        source_title: "Quick keep",
      },
      {
        ...base,
        key: "drive/W/downloads/c.mp4",
        sha256: "c",
        source_kind: "drive",
        source_title: "Dropped",
      },
      {
        ...base,
        key: "drive/W/downloads/d.mp4",
        sha256: "d",
        source_kind: "drive",
        source_title: "Undecided",
      },
    ])
    .returning({ id: lake_objects.id });
  return {
    wwa: wwa.id,
    bruiser: bruiser.id,
    crusher: crusher.id,
    kept: kept.id,
    quick: quick.id,
    dropped: dropped.id,
    undecided: undecided.id,
  };
}

async function reviewAll(tx: Tx, ids: Awaited<ReturnType<typeof seed>>) {
  await recordReview(
    tx,
    ids.kept,
    {
      decision: "keep",
      kind: "match",
      guessed: {
        promotion: "wwa",
        date: "1975-03",
        wrestlers: ["Dick the Bruiser", "crusher lisowski", "Luke Graham"],
      },
    },
    null,
  );
  await recordReview(tx, ids.quick, { decision: "keep", kind: null }, null);
  await recordReview(tx, ids.dropped, { decision: "drop", kind: null }, null);
}

describe("promoteKeptVideos", () => {
  it("plans without writing on a dry run", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await reviewAll(tx, ids);

      const report = await promoteKeptVideos(tx, { apply: false, by: null });
      expect(report.written).toBe(0);
      expect(report.plans.map((p) => p.objectId).sort()).toEqual([ids.kept, ids.quick].sort());

      const plan = report.plans.find((p) => p.objectId === ids.kept);
      expect(plan).toMatchObject({
        action: "create",
        title: "WWA: Bruiser & Crusher vs the Blackjacks",
        kind: "match",
        date: "1975-03",
        datePrecision: "month",
        territoryId: ids.wwa,
        wrestlerIds: [ids.bruiser, ids.crusher],
        unmatchedWrestlers: ["Luke Graham"],
        unmatchedPromotion: null,
      });
      expect(await tx.select().from(videos)).toEqual([]);
    });
  });

  it("writes the video, its wrestlers, a promotion row and a pending wrestler", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await reviewAll(tx, ids);
      await tx.insert(lake_derivatives).values({
        object_id: ids.kept,
        purpose: "web",
        bucket: "pw-curated",
        key: "web/AAAAAAAAAAA.mp4",
        made_by: "render",
      });

      const report = await promoteKeptVideos(tx, { apply: true, by: null });
      expect(report.written).toBe(2);

      const [v] = await tx.select().from(videos).where(eq(videos.lake_object_id, ids.kept));
      expect(v).toMatchObject({
        title: "WWA: Bruiser & Crusher vs the Blackjacks",
        kind: "match",
        video_date: "1975-03",
        video_date_precision: "month",
        territory_id: ids.wwa,
        original_url: "https://www.youtube.com/watch?v=AAAAAAAAAAA",
        original_channel: "Indy Vault",
        web_bucket: "pw-curated",
        web_key: "web/AAAAAAAAAAA.mp4",
        duration_s: 840,
      });
      const apps = await tx
        .select()
        .from(video_appearances)
        .where(eq(video_appearances.video_id, v.id));
      expect(apps.map((a) => a.wrestler_id).sort()).toEqual([ids.bruiser, ids.crusher].sort());

      const promos = await tx
        .select()
        .from(lake_promotions)
        .where(eq(lake_promotions.object_id, ids.kept));
      expect(promos).toHaveLength(1);
      expect(promos[0]).toMatchObject({ target_table: "videos", target_id: v.id });

      const [obj] = await tx
        .select({ stage: lake_objects.stage })
        .from(lake_objects)
        .where(eq(lake_objects.id, ids.kept));
      expect(obj.stage).toBe("promoted");

      const pending = await tx.select().from(pending_wrestlers);
      expect(pending.map((p) => p.printed_name)).toEqual(["Luke Graham"]);

      // A second run finds nothing new.
      expect((await promoteKeptVideos(tx, { apply: true, by: null })).plans).toEqual([]);
    });
  });

  it("never promotes the machine guess", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await guessPending(tx);
      await recordReview(tx, ids.quick, { decision: "keep", kind: null }, null);

      await promoteKeptVideos(tx, { apply: true, by: null });
      const [v] = await tx.select().from(videos).where(eq(videos.lake_object_id, ids.quick));
      expect(v).toMatchObject({ kind: null, video_date: null, territory_id: null });
      // The undecided video with only a machine guess is not promoted.
      expect(
        await tx.select().from(videos).where(eq(videos.lake_object_id, ids.undecided)),
      ).toEqual([]);
    });
  });

  it("updates a promoted video after a new review", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await reviewAll(tx, ids);
      await promoteKeptVideos(tx, { apply: true, by: null });
      // Make the next review strictly newer than the promotion.
      await tx.execute(
        sql`UPDATE lake.promotions SET promoted_at = now() - interval '1 hour' WHERE object_id = ${ids.kept}`,
      );

      await recordReview(
        tx,
        ids.kept,
        {
          decision: "keep",
          kind: "full_show",
          guessed: { date: "1975-03-14", wrestlers: ["The Bruiser"] },
        },
        null,
      );
      const report = await promoteKeptVideos(tx, { apply: true, by: null });
      expect(report.plans.map((p) => [p.objectId, p.action])).toEqual([[ids.kept, "update"]]);

      const [v] = await tx.select().from(videos).where(eq(videos.lake_object_id, ids.kept));
      expect(v).toMatchObject({
        kind: "full_show",
        video_date: "1975-03-14",
        video_date_precision: "day",
        territory_id: null,
      });
      const apps = await tx
        .select()
        .from(video_appearances)
        .where(eq(video_appearances.video_id, v.id));
      expect(apps.map((a) => a.wrestler_id)).toEqual([ids.bruiser]);
      expect(
        await tx.select().from(lake_promotions).where(eq(lake_promotions.object_id, ids.kept)),
      ).toHaveLength(2);
    });
  });

  it("skips a keep reviewed as not wrestling and reports names it cannot place", async () => {
    await withTx(async (tx) => {
      const ids = await seed(tx);
      await tx.insert(wrestlers).values({ primary_ring_name: "Crusher Lisowski" });
      await recordReview(tx, ids.quick, { decision: "keep", kind: "not_wrestling" }, null);
      await recordReview(
        tx,
        ids.kept,
        {
          decision: "keep",
          kind: "match",
          guessed: {
            promotion: "Nowhere Wrestling",
            date: "spring 1975",
            wrestlers: ["Crusher Lisowski"],
          },
        },
        null,
      );

      const report = await promoteKeptVideos(tx, { apply: false, by: null });
      expect(report.plans.find((p) => p.objectId === ids.quick)?.skipped).toBe(
        "kind is not_wrestling",
      );
      expect(report.plans.find((p) => p.objectId === ids.kept)).toMatchObject({
        unmatchedPromotion: "Nowhere Wrestling",
        badDate: "spring 1975",
        date: null,
        wrestlerIds: [],
        ambiguousWrestlers: ["Crusher Lisowski"],
        unmatchedWrestlers: [],
      });
    });
  });
});
