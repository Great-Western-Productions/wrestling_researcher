import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildTvRatingsMigration,
  loadTvRatings,
  parseCsv,
} from "@/scripts/generate-tv-ratings-migration";

const rows = loadTvRatings();

describe("the TV ratings load", () => {
  it("matches the committed migration", () => {
    const file = path.resolve(__dirname, "../../lib/db/migrations/0022_tv_ratings_data.sql");
    expect(fs.readFileSync(file, "utf8")).toBe(buildTvRatingsMigration(rows));
  });

  it("names a page scan for every verified rating, and a reason for the rest", () => {
    expect(rows).toHaveLength(144);
    for (const r of rows) {
      if (r.status === "verified") expect(r.scan_file, r.source_name).toBeTruthy();
      else expect(r.status_note, r.source_name).toBeTruthy();
    }
  });

  it("recomputes every calculated share from the row", () => {
    for (const r of rows.filter((r) => r.share_calculated)) {
      const inUse = r.sets_in_use
        ? Number(r.sets_in_use)
        : (Number(r.rival_rating) / Number(r.rival_share)) * 100;
      const share = (Number(r.rating) / inUse) * 100;
      expect(Math.abs(share - Number(r.share_calculated)), r.source_name).toBeLessThan(0.51);
    }
  });

  it("parses quoted commas and quotes", () => {
    expect(parseCsv('a,b\n"x, ""y""",\n')).toEqual([{ a: 'x, "y"', b: "" }]);
  });
});
