import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { addStateLawNote, addStateRegulator, upsertStateLaw } from "@/lib/db-ops/state-laws";
import {
  getLawById,
  getStateLawDetail,
  listLaws,
  listStateCoverage,
} from "@/lib/queries/state-laws";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

// Migrations 0016 and 0017 load all 50 states, so these read real rows.
describe("state laws loaded by migration", () => {
  it("lists all 50 states with their counts", async () => {
    const states = await withTx((tx) => listStateCoverage(tx));
    expect(states).toHaveLength(50);
    expect(states.every((s) => s.law_count > 0)).toBe(true);
    const wa = states.find((s) => s.state === "WA");
    expect(wa?.slug).toBe("washington");
    expect(wa?.law_count).toBeGreaterThan(15);
    expect(wa?.regulator_count).toBe(5);
  });

  it("holds no Markdown marks in any text column", async () => {
    const rows = await withTx((tx) =>
      tx.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM state_laws
         WHERE concat_ws(' ', heading, citation, provisions, body, source_text, status_note)
               LIKE '%**%'`),
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("filters by state, year range, kind, status and text", async () => {
    const [wa1933, cases, unverified, sunday] = await withTx((tx) =>
      Promise.all([
        listLaws(tx, { state: "WA", yearFrom: 1933, yearTo: 1933 }),
        listLaws(tx, { state: "OR", kind: "case" }),
        listLaws(tx, { state: "KS", status: "unverified" }),
        listLaws(tx, { state: "ND", q: "held on Sunday" }),
      ]),
    );
    expect(wa1933.map((l) => l.short_name)).toContain("State Athletic Commission act");
    expect(cases.some((l) => l.heading === "State v. Hunter")).toBe(true);
    expect(unverified.length).toBeGreaterThan(0);
    expect(unverified.every((l) => l.status === "unverified")).toBe(true);
    expect(sunday.length).toBeGreaterThan(0);
  });

  it("dates Portland's commission from its founding in 1917, not its last year", async () => {
    const detail = await withTx((tx) => getStateLawDetail(tx, "oregon"));
    const portland = detail?.regulators.filter((r) => r.body.startsWith("Portland Boxing"));
    expect(portland).toHaveLength(1);
    expect(portland?.[0]).toMatchObject({ from_year: 1917, to_year: 1987 });
    const entry = detail?.laws.find((l) => l.heading === "1917: Portland boxing commission");
    expect(entry).toMatchObject({ kind: "city", status: "verified_in_part" });
  });

  it.each([
    ["florida", "Miami Beach Boxing Commission", 1921, 1961],
    ["florida", "Miami Boxing and Wrestling Commission", 1921, 1950],
    ["kansas", "Athletic Commission (seven appointed members)", 1976, 1979],
    ["missouri", "Office of Athletics under", 1974, 1983],
    ["nebraska", "Department of Health", 1942, 1957],
    ["ohio", "Cleveland Boxing and Wrestling Commission", 1916, null],
    ["oklahoma", "Athletic Commission of the City of Tulsa", 1927, null],
    ["pennsylvania", "State Athletic Commission (Department of State)", 1956, null],
  ])("dates %s: %s from %i", async (slug, body, from_year, to_year) => {
    const detail = await withTx((tx) => getStateLawDetail(tx, slug));
    const found = detail?.regulators.filter((r) => r.body.startsWith(body));
    expect(found).toHaveLength(1);
    expect(found?.[0]).toMatchObject({ from_year, to_year });
  });

  it("returns a state with its laws, regulators, sources and notes, and one law by id", async () => {
    const detail = await withTx((tx) => getStateLawDetail(tx, "oregon"));
    expect(detail?.coverage.name).toBe("Oregon");
    expect(detail?.regulators.length).toBe(6);
    expect(detail?.sources.length).toBe(44);
    expect(detail?.notes.some((n) => n.section === "open_question")).toBe(true);
    const first = detail?.laws[0];
    const law = await withTx((tx) => getLawById(tx, first?.id ?? -1));
    expect(law?.heading).toBe(first?.heading);
    expect(await withTx((tx) => getStateLawDetail(tx, "atlantis"))).toBeNull();
  });
});

describe("state law writes", () => {
  it("adds a law for a new state, then replaces it on the same key", async () => {
    const result = await withTx(async (tx) => {
      // Every state is loaded, so clear one to stand in for a new state.
      await tx.execute(sql`DELETE FROM state_law_coverage WHERE state = 'MN'`);
      const input = {
        state: "mn",
        kind: "law" as const,
        heading: "1915: boxing commission act",
        year_label: "1915",
        year_from: 1915,
        status: "unverified" as const,
      };
      const a = await upsertStateLaw(tx, input);
      const b = await upsertStateLaw(tx, { ...input, status: "verified", citation: "Laws 1915" });
      await addStateRegulator(tx, { state: "MN", body: "State Boxing Commission" });
      await addStateLawNote(tx, { state: "MN", section: "open_question", body: "Tax rate?" });
      return { a, b, detail: await getStateLawDetail(tx, "minnesota") };
    });
    expect(result.a.created).toBe(true);
    expect(result.b).toEqual({ id: result.a.id, created: false });
    expect(result.detail?.laws).toHaveLength(1);
    expect(result.detail?.laws[0]).toMatchObject({ status: "verified", citation: "Laws 1915" });
    expect(result.detail?.regulators).toHaveLength(1);
  });

  it("refuses an unknown state or kind", async () => {
    await expect(
      withTx((tx) => upsertStateLaw(tx, { state: "ZZ", kind: "law", heading: "x" })),
    ).rejects.toThrow(/Unknown state/);
    await expect(
      // biome-ignore lint/suspicious/noExplicitAny: passing a kind the type forbids is the point
      withTx((tx) => upsertStateLaw(tx, { state: "WA", kind: "rumor" as any, heading: "x" })),
    ).rejects.toThrow(/Unknown kind/);
  });
});
