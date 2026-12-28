import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { type TvRatingInput, upsertTvRating } from "@/lib/db-ops/tv-ratings";
import { listTvRatings } from "@/lib/queries/tv-ratings";
import { REGISTRY } from "@/mcp/api";
import { loadTvRatings } from "@/scripts/generate-tv-ratings-migration";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

const input: TvRatingInput = {
  market: "Lubbock",
  state: "tx",
  station: "KCBD",
  program: "Wrestling",
  date_from: "1962-03-03",
  date_basis: "broadcast",
  day: "Sat",
  start_time: "22:30",
  rating: 14.2,
  rating_service: "ARB",
  source_name: "Test report",
  status: "unverified",
};

// Migration 0022 loads the CSV, so these read real rows.
describe("TV ratings loaded by migration", () => {
  it("holds every CSV row with its figures", async () => {
    const rows = await withTx((tx) => listTvRatings(tx, {}));
    const pick = (r: Record<string, unknown>) =>
      [
        r.market,
        r.state,
        r.station,
        r.program,
        r.date_from,
        r.date_to,
        r.day || null,
        r.start_time || null,
        r.end_time || null,
        Number(r.rating),
        r.share_calculated ? Number(r.share_calculated) : null,
        r.rival_rating ? Number(r.rival_rating) : null,
        r.status,
      ].join("|");
    expect(rows.map(pick).sort()).toEqual(loadTvRatings().map(pick).sort());
  });

  it("filters by market, state, station, year, status and text", async () => {
    const [fortWorth, texas, wnew, sixties, ads, seaHunt] = await withTx((tx) =>
      Promise.all([
        listTvRatings(tx, { market: "fort worth" }),
        listTvRatings(tx, { state: "tx" }),
        listTvRatings(tx, { station: "WNEW" }),
        listTvRatings(tx, { yearFrom: 1962 }),
        listTvRatings(tx, { status: "unverified" }),
        listTvRatings(tx, { q: "sea hunt", market: "Houston" }),
      ]),
    );
    expect(fortWorth.every((r) => r.market === "Dallas")).toBe(true);
    expect(fortWorth).toHaveLength(2);
    expect(new Set(texas.map((r) => r.market))).toEqual(
      new Set(["Amarillo", "Dallas", "Houston", "San Antonio"]),
    );
    expect(wnew).toHaveLength(48);
    expect(sixties).toHaveLength(49);
    expect(ads).toHaveLength(3);
    expect(seaHunt).toHaveLength(3);
  });

  it("adds a rating with its town, then replaces it", async () => {
    await withTx(async (tx) => {
      const first = await upsertTvRating(tx, input);
      expect(first.created).toBe(true);
      const again = await upsertTvRating(tx, { ...input, rating: 15, share: 41 });
      expect(again).toEqual({ id: first.id, created: false });
      const [row] = await listTvRatings(tx, { market: "Lubbock" });
      expect(row).toMatchObject({ state: "TX", date_to: "1962-03-03", rating: 15, share: 41 });
    });
  });

  it("replaces a row whose day and time are unknown", async () => {
    await withTx(async (tx) => {
      const bare = { ...input, day: null, start_time: null };
      const first = await upsertTvRating(tx, bare);
      expect((await upsertTvRating(tx, bare)).id).toBe(first.id);
    });
  });

  it("refuses an unknown status and a missing rating", async () => {
    await withTx(async (tx) => {
      const bad = { ...input, status: "probable" } as unknown as TvRatingInput;
      await expect(upsertTvRating(tx, bad)).rejects.toThrow("Unknown status");
      const none = { ...input, rating: undefined } as unknown as TvRatingInput;
      await expect(upsertTvRating(tx, none)).rejects.toThrow("rating is required");
    });
  });

  it("is on the MCP surface and readable by pwr_reader", async () => {
    await withTx(async (tx) => {
      const found = (await REGISTRY["tvRatings.find"]?.(tx, { state: "OR" })) as unknown[];
      expect(found).toHaveLength(2);
      const [grant] = await tx.execute<{ ok: boolean }>(
        sql`SELECT has_table_privilege('pwr_reader', 'tv_ratings', 'SELECT') AS ok`,
      );
      expect(grant?.ok).toBe(true);
    });
  });
});
