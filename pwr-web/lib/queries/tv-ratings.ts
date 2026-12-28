import { type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

export type TvRatingRow = {
  id: number;
  market_id: number;
  market: string;
  state: string;
  market_label: string;
  station: string;
  program: string;
  date_from: string;
  date_to: string;
  date_basis: string;
  day: string | null;
  start_time: string | null;
  end_time: string | null;
  rating: number;
  share: number | null;
  share_calculated: number | null;
  sets_in_use: number | null;
  sets_in_use_calculated: number | null;
  homes: number | null;
  rating_service: string;
  rival_program: string | null;
  rival_station: string | null;
  rival_rating: number | null;
  rival_share: number | null;
  source_name: string;
  source_url: string | null;
  source_page: string | null;
  scan_key: string | null;
  status: string;
  status_note: string | null;
  notes: string | null;
};

export type TvRatingFilters = {
  /** Text in the city or in the market as printed ("Fort Worth"). */
  market?: string;
  state?: string;
  station?: string;
  status?: string;
  yearFrom?: number;
  yearTo?: number;
  /** Text in the show, the rival show or the notes. */
  q?: string;
};

/** Ratings, oldest first. */
export async function listTvRatings(db: Db, filters: TvRatingFilters): Promise<TvRatingRow[]> {
  const conds: SQL[] = [];
  if (filters.market) {
    const like = `%${filters.market}%`;
    conds.push(sql`(m.name ILIKE ${like} OR r.market_label ILIKE ${like})`);
  }
  if (filters.state) conds.push(sql`m.state = ${filters.state.toUpperCase()}`);
  if (filters.station) conds.push(sql`r.station ILIKE ${`${filters.station}%`}`);
  if (filters.status) conds.push(sql`r.status = ${filters.status}`);
  if (filters.yearFrom !== undefined) {
    conds.push(sql`extract(year FROM r.date_to) >= ${filters.yearFrom}`);
  }
  if (filters.yearTo !== undefined) {
    conds.push(sql`extract(year FROM r.date_from) <= ${filters.yearTo}`);
  }
  if (filters.q) {
    const like = `%${filters.q}%`;
    conds.push(
      sql`(r.program ILIKE ${like} OR r.rival_program ILIKE ${like} OR r.notes ILIKE ${like})`,
    );
  }
  const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
  const rows = await db.execute<TvRatingRow>(sql`
    SELECT r.id, r.market_id, m.name AS market, m.state, r.market_label, r.station, r.program,
           r.date_from::text AS date_from, r.date_to::text AS date_to, r.date_basis, r.day,
           to_char(r.start_time, 'HH24:MI') AS start_time,
           to_char(r.end_time, 'HH24:MI') AS end_time,
           r.rating::float8 AS rating, r.share::float8 AS share,
           r.share_calculated::float8 AS share_calculated,
           r.sets_in_use::float8 AS sets_in_use,
           r.sets_in_use_calculated::float8 AS sets_in_use_calculated,
           r.homes, r.rating_service, r.rival_program, r.rival_station,
           r.rival_rating::float8 AS rival_rating, r.rival_share::float8 AS rival_share,
           r.source_name, r.source_url, r.source_page, r.scan_key, r.status, r.status_note,
           r.notes
      FROM tv_ratings r
      JOIN markets m ON m.id = r.market_id
      ${where}
     ORDER BY r.date_from, m.name, r.station, r.id
  `);
  return [...rows];
}
