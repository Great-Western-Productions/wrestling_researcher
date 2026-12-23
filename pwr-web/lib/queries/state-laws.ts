import { type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

export const LAW_KIND_LABELS: Record<string, string> = {
  law: "Law",
  rule: "Rule",
  city: "City",
  bill: "Failed bill",
  case: "Court case",
  opinion: "AG opinion",
};

export const LAW_STATUS_LABELS: Record<string, string> = {
  verified: "Verified",
  verified_in_part: "Verified in part",
  unverified: "Unverified",
};

export type StateCoverageRow = {
  state: string;
  name: string;
  slug: string;
  title: string | null;
  first_year: number | null;
  last_year: number | null;
  researched_on: string | null;
  law_count: number;
  verified_count: number;
  regulator_count: number;
  source_count: number;
};

export type StateLawRow = {
  id: number;
  state: string;
  state_name: string;
  state_slug: string;
  kind: string;
  position: number;
  heading: string;
  year_label: string | null;
  year_from: number | null;
  year_to: number | null;
  short_name: string;
  citation: string | null;
  title_text: string | null;
  effective_text: string | null;
  provisions: string | null;
  source_text: string | null;
  status: string | null;
  status_note: string | null;
  disagreement: string | null;
  repeal_text: string | null;
  body: string | null;
};

export type StateRegulatorRow = {
  id: number;
  state: string;
  position: number;
  body: string;
  years_text: string | null;
  from_year: number | null;
  to_year: number | null;
  parent_agency: string | null;
  reach: string | null;
  source_text: string | null;
};

export type StateLawSourceRow = {
  id: number;
  position: number;
  ref: string;
  description: string | null;
  source_class: string | null;
  read_on: string | null;
  group_label: string | null;
};

export type StateLawNoteRow = {
  id: number;
  section: string;
  position: number;
  heading: string | null;
  body: string;
};

export type LawFilters = {
  state?: string;
  kind?: string;
  status?: string;
  yearFrom?: number;
  yearTo?: number;
  q?: string;
};

const COVERAGE_SELECT = sql`
  SELECT c.state, c.name, c.slug, c.title, c.first_year, c.last_year,
         c.researched_on::text AS researched_on,
         (SELECT count(*)::int FROM state_laws l WHERE l.state = c.state) AS law_count,
         (SELECT count(*)::int FROM state_laws l
           WHERE l.state = c.state AND l.status = 'verified') AS verified_count,
         (SELECT count(*)::int FROM state_regulators r WHERE r.state = c.state) AS regulator_count,
         (SELECT count(*)::int FROM state_law_sources s WHERE s.state = c.state) AS source_count
    FROM state_law_coverage c
`;

const LAW_SELECT = sql`
  SELECT l.id, l.state, c.name AS state_name, c.slug AS state_slug, l.kind, l.position,
         l.heading, l.year_label, l.year_from, l.year_to, l.short_name, l.citation,
         l.title_text, l.effective_text, l.provisions, l.source_text, l.status,
         l.status_note, l.disagreement, l.repeal_text, l.body
    FROM state_laws l
    JOIN state_law_coverage c ON c.state = l.state
`;

export async function listStateCoverage(db: Db): Promise<StateCoverageRow[]> {
  const rows = await db.execute<StateCoverageRow>(sql`${COVERAGE_SELECT} ORDER BY c.name`);
  return [...rows];
}

/**
 * Laws across states, oldest first. A law with a span (year_from to year_to)
 * matches a year range when the two overlap.
 */
export async function listLaws(db: Db, filters: LawFilters): Promise<StateLawRow[]> {
  const conds: SQL[] = [];
  if (filters.state) conds.push(sql`l.state = ${filters.state}`);
  if (filters.kind) conds.push(sql`l.kind = ${filters.kind}`);
  if (filters.status) conds.push(sql`l.status = ${filters.status}`);
  if (filters.yearFrom !== undefined) {
    conds.push(sql`COALESCE(l.year_to, l.year_from) >= ${filters.yearFrom}`);
  }
  if (filters.yearTo !== undefined) conds.push(sql`l.year_from <= ${filters.yearTo}`);
  if (filters.q) {
    const like = `%${filters.q}%`;
    conds.push(sql`(l.heading ILIKE ${like} OR l.citation ILIKE ${like}
                    OR l.provisions ILIKE ${like} OR l.body ILIKE ${like}
                    OR l.title_text ILIKE ${like})`);
  }
  const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
  const rows = await db.execute<StateLawRow>(sql`
    ${LAW_SELECT} ${where}
    ORDER BY l.year_from ASC NULLS LAST, c.name ASC, l.position ASC
  `);
  return [...rows];
}

export async function getLawById(db: Db, id: number): Promise<StateLawRow | null> {
  const rows = await db.execute<StateLawRow>(sql`${LAW_SELECT} WHERE l.id = ${id}`);
  return rows[0] ?? null;
}

export type StateLawDetail = {
  coverage: StateCoverageRow;
  laws: StateLawRow[];
  regulators: StateRegulatorRow[];
  sources: StateLawSourceRow[];
  notes: StateLawNoteRow[];
};

export async function getStateLawDetail(db: Db, slug: string): Promise<StateLawDetail | null> {
  const cov = await db.execute<StateCoverageRow>(sql`${COVERAGE_SELECT} WHERE c.slug = ${slug}`);
  const coverage = cov[0];
  if (!coverage) return null;
  const [laws, regulators, sources, notes] = await Promise.all([
    db.execute<StateLawRow>(sql`
      ${LAW_SELECT} WHERE l.state = ${coverage.state}
      ORDER BY l.year_from ASC NULLS LAST, l.position ASC`),
    db.execute<StateRegulatorRow>(sql`
      SELECT id, state, position, body, years_text, from_year, to_year, parent_agency, reach,
             source_text
        FROM state_regulators WHERE state = ${coverage.state} ORDER BY position`),
    db.execute<StateLawSourceRow>(sql`
      SELECT id, position, ref, description, source_class, read_on, group_label
        FROM state_law_sources WHERE state = ${coverage.state} ORDER BY position`),
    db.execute<StateLawNoteRow>(sql`
      SELECT id, section, position, heading, body
        FROM state_law_notes WHERE state = ${coverage.state} ORDER BY position`),
  ]);
  return {
    coverage,
    laws: [...laws],
    regulators: [...regulators],
    sources: [...sources],
    notes: [...notes],
  };
}
