import { type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

export type ReignRow = {
  reign_id: number;
  title_id: number;
  title_name: string;
  wrestler_id: number | null;
  holder_display: string | null;
  participant_names: string[] | null;
  is_vacancy: boolean;
  sequence_order: number;
  start_date: string | null;
  end_date: string | null;
  start_date_precision: string | null;
  end_date_precision: string | null;
  duration_days: number | null;
  won_in_city: string | null;
  won_in_state: string | null;
  won_in_country: string | null;
  source_url: string | null;
  notes: string | null;
};

export type ReignFilters = {
  title?: string;
  holder?: string;
  yearFrom?: number;
  yearTo?: number;
};

// Dates are text of varying precision ("1971", "1971-03", "1971-03-01").
const START_YEAR = sql`substring(start_date from '^[0-9]{4}')::int`;
const END_YEAR = sql`substring(end_date from '^[0-9]{4}')::int`;

/**
 * Title reigns in lineage order. A reign matches a year range when the two
 * overlap; one with no recorded end counts by its start year.
 */
export async function listReigns(db: Db, filters: ReignFilters): Promise<ReignRow[]> {
  const conds: SQL[] = [];
  if (filters.title) conds.push(sql`title_name ILIKE ${`%${filters.title}%`}`);
  if (filters.holder) {
    const like = `%${filters.holder}%`;
    conds.push(sql`(holder_display ILIKE ${like} OR wrestler_name ILIKE ${like}
                    OR array_to_string(participant_names, ', ') ILIKE ${like})`);
  }
  if (filters.yearFrom !== undefined) {
    conds.push(sql`COALESCE(${END_YEAR}, ${START_YEAR}) >= ${filters.yearFrom}`);
  }
  if (filters.yearTo !== undefined) conds.push(sql`${START_YEAR} <= ${filters.yearTo}`);
  const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
  const rows = await db.execute<ReignRow>(sql`
    SELECT reign_id, title_id, title_name, wrestler_id, holder_display, participant_names,
           is_vacancy, sequence_order, start_date, end_date, start_date_precision,
           end_date_precision, duration_days, won_in_city, won_in_state, won_in_country,
           source_url, notes
      FROM v_reigns_full ${where}
     ORDER BY title_name, title_id, sequence_order
  `);
  return [...rows];
}
