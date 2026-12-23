import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { LAW_KINDS, LAW_STATUSES, NOTE_SECTIONS, STATE_NAMES } from "@/lib/state-laws/parse";
import { ValidationError } from "./books";

type Db = PostgresJsDatabase<typeof schema>;

export type StateCoverageInput = {
  state: string;
  title?: string | null;
  first_year?: number | null;
  last_year?: number | null;
  /** ISO date, YYYY-MM-DD. */
  researched_on?: string | null;
};

export type StateLawInput = {
  state: string;
  kind: (typeof LAW_KINDS)[number];
  /** The entry's name and, with state and kind, its key: "1933: State Athletic Commission act". */
  heading: string;
  short_name?: string | null;
  year_label?: string | null;
  year_from?: number | null;
  year_to?: number | null;
  citation?: string | null;
  title_text?: string | null;
  effective_text?: string | null;
  provisions?: string | null;
  source_text?: string | null;
  status?: (typeof LAW_STATUSES)[number] | null;
  status_note?: string | null;
  disagreement?: string | null;
  repeal_text?: string | null;
  body?: string | null;
};

export type StateRegulatorInput = {
  state: string;
  body: string;
  years_text?: string | null;
  from_year?: number | null;
  to_year?: number | null;
  parent_agency?: string | null;
  reach?: string | null;
  source_text?: string | null;
};

export type StateLawSourceInput = {
  state: string;
  ref: string;
  description?: string | null;
  source_class?: string | null;
  read_on?: string | null;
  group_label?: string | null;
};

export type StateLawNoteInput = {
  state: string;
  section: (typeof NOTE_SECTIONS)[number];
  heading?: string | null;
  body: string;
};

function stateCode(state: string): string {
  const code = (state ?? "").trim().toUpperCase();
  if (!STATE_NAMES[code]) throw new ValidationError(`Unknown state code: ${state}`);
  return code;
}

function required(value: string | null | undefined, name: string): string {
  const v = (value ?? "").trim();
  if (!v) throw new ValidationError(`${name} is required.`);
  return v;
}

/** Makes sure the state has a coverage row, which every other law table points at. */
async function ensureCoverage(db: Db, state: string): Promise<void> {
  const name = STATE_NAMES[state] ?? state;
  await db.execute(sql`
    INSERT INTO state_law_coverage (state, name, slug)
    VALUES (${state}, ${name}, ${name.toLowerCase().replace(/ /g, "-")})
    ON CONFLICT (state) DO NOTHING
  `);
}

async function nextPosition(db: Db, table: string, state: string): Promise<number> {
  const rows = await db.execute<{ n: number }>(
    sql`SELECT COALESCE(max(position), 0)::int + 1 AS n FROM ${sql.raw(`"${table}"`)} WHERE state = ${state}`,
  );
  return rows[0]?.n ?? 1;
}

export async function setStateCoverage(db: Db, input: StateCoverageInput): Promise<string> {
  const state = stateCode(input.state);
  await ensureCoverage(db, state);
  await db.execute(sql`
    UPDATE state_law_coverage
       SET title = COALESCE(${input.title ?? null}, title),
           first_year = COALESCE(${input.first_year ?? null}, first_year),
           last_year = COALESCE(${input.last_year ?? null}, last_year),
           researched_on = COALESCE(${input.researched_on ?? null}::date, researched_on),
           updated_at = CURRENT_TIMESTAMP
     WHERE state = ${state}
  `);
  return state;
}

/**
 * Adds a law, or replaces the one with the same state, kind and heading. A
 * field left out of the input is stored as null on both paths, so send the
 * whole entry.
 */
export async function upsertStateLaw(
  db: Db,
  input: StateLawInput,
): Promise<{ id: number; created: boolean }> {
  const state = stateCode(input.state);
  const heading = required(input.heading, "heading");
  if (!LAW_KINDS.includes(input.kind)) throw new ValidationError(`Unknown kind: ${input.kind}`);
  if (input.status && !LAW_STATUSES.includes(input.status)) {
    throw new ValidationError(`Unknown status: ${input.status}`);
  }
  await ensureCoverage(db, state);
  const position = await nextPosition(db, "state_laws", state);
  const rows = await db.execute<{ id: number; created: boolean }>(sql`
    INSERT INTO state_laws (state, kind, position, heading, year_label, year_from, year_to,
                            short_name, citation, title_text, effective_text, provisions,
                            source_text, status, status_note, disagreement, repeal_text, body)
    VALUES (${state}, ${input.kind}, ${position}, ${heading}, ${input.year_label ?? null},
            ${input.year_from ?? null}, ${input.year_to ?? null},
            ${(input.short_name ?? "").trim() || heading}, ${input.citation ?? null},
            ${input.title_text ?? null}, ${input.effective_text ?? null},
            ${input.provisions ?? null}, ${input.source_text ?? null}, ${input.status ?? null},
            ${input.status_note ?? null}, ${input.disagreement ?? null},
            ${input.repeal_text ?? null}, ${input.body ?? null})
    ON CONFLICT (state, kind, heading) DO UPDATE
       SET year_label = EXCLUDED.year_label, year_from = EXCLUDED.year_from,
           year_to = EXCLUDED.year_to, short_name = EXCLUDED.short_name,
           citation = EXCLUDED.citation, title_text = EXCLUDED.title_text,
           effective_text = EXCLUDED.effective_text, provisions = EXCLUDED.provisions,
           source_text = EXCLUDED.source_text, status = EXCLUDED.status,
           status_note = EXCLUDED.status_note, disagreement = EXCLUDED.disagreement,
           repeal_text = EXCLUDED.repeal_text, body = EXCLUDED.body,
           updated_at = CURRENT_TIMESTAMP
    RETURNING id, (xmax = 0) AS created
  `);
  const row = rows[0];
  if (!row) throw new Error("upsertStateLaw returned no row");
  return { id: row.id, created: row.created };
}

export async function addStateRegulator(db: Db, input: StateRegulatorInput): Promise<number> {
  const state = stateCode(input.state);
  const body = required(input.body, "body");
  await ensureCoverage(db, state);
  const position = await nextPosition(db, "state_regulators", state);
  const rows = await db.execute<{ id: number }>(sql`
    INSERT INTO state_regulators (state, position, body, years_text, from_year, to_year,
                                  parent_agency, reach, source_text)
    VALUES (${state}, ${position}, ${body}, ${input.years_text ?? null},
            ${input.from_year ?? null}, ${input.to_year ?? null}, ${input.parent_agency ?? null},
            ${input.reach ?? null}, ${input.source_text ?? null})
    RETURNING id
  `);
  return rows[0]?.id as number;
}

export async function addStateLawSource(db: Db, input: StateLawSourceInput): Promise<number> {
  const state = stateCode(input.state);
  const ref = required(input.ref, "ref");
  await ensureCoverage(db, state);
  const position = await nextPosition(db, "state_law_sources", state);
  const rows = await db.execute<{ id: number }>(sql`
    INSERT INTO state_law_sources (state, position, ref, description, source_class, read_on,
                                   group_label)
    VALUES (${state}, ${position}, ${ref}, ${input.description ?? null},
            ${input.source_class ?? null}, ${input.read_on ?? null}, ${input.group_label ?? null})
    RETURNING id
  `);
  return rows[0]?.id as number;
}

export async function addStateLawNote(db: Db, input: StateLawNoteInput): Promise<number> {
  const state = stateCode(input.state);
  const body = required(input.body, "body");
  if (!NOTE_SECTIONS.includes(input.section)) {
    throw new ValidationError(`Unknown section: ${input.section}`);
  }
  await ensureCoverage(db, state);
  const position = await nextPosition(db, "state_law_notes", state);
  const rows = await db.execute<{ id: number }>(sql`
    INSERT INTO state_law_notes (state, section, position, heading, body)
    VALUES (${state}, ${input.section}, ${position}, ${input.heading ?? null}, ${body})
    RETURNING id
  `);
  return rows[0]?.id as number;
}
