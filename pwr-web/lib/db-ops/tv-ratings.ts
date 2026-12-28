import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { ValidationError } from "./books";

type Db = PostgresJsDatabase<typeof schema>;

export const DATE_BASES = ["broadcast", "survey", "month", "published"] as const;
export const RATING_STATUSES = ["verified", "verified_in_part", "unverified"] as const;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export type TvRatingInput = {
  /** City and two-letter state. The town is added to `markets` when missing. */
  market: string;
  state: string;
  /** The market as printed, when it names more than the city ("Dallas-Fort Worth"). */
  market_label?: string | null;
  station: string;
  program: string;
  /** ISO dates, YYYY-MM-DD. date_to defaults to date_from. */
  date_from: string;
  date_to?: string | null;
  date_basis: (typeof DATE_BASES)[number];
  day?: (typeof DAYS)[number] | null;
  /** 24-hour local time, HH:MM. */
  start_time?: string | null;
  end_time?: string | null;
  rating: number;
  /** Printed figures only. */
  share?: number | null;
  sets_in_use?: number | null;
  /** Figures worked out from the rival show's rating and share. */
  share_calculated?: number | null;
  sets_in_use_calculated?: number | null;
  homes?: number | null;
  rating_service: string;
  rival_program?: string | null;
  rival_station?: string | null;
  rival_rating?: number | null;
  rival_share?: number | null;
  source_name: string;
  source_url?: string | null;
  source_page?: string | null;
  /** The page scan's key in the pw-raw bucket. */
  scan_key?: string | null;
  status: (typeof RATING_STATUSES)[number];
  status_note?: string | null;
  notes?: string | null;
};

function required(value: string | null | undefined, name: string): string {
  const v = (value ?? "").trim();
  if (!v) throw new ValidationError(`${name} is required.`);
  return v;
}

function oneOf(value: string, allowed: readonly string[], name: string): void {
  if (!allowed.includes(value)) throw new ValidationError(`Unknown ${name}: ${value}`);
}

/**
 * Adds a rating, or replaces the one with the same market, station, date_from,
 * day, start_time, program and rating_service. A field left out of the input is
 * stored as null on both paths, so send the whole row.
 */
export async function upsertTvRating(
  db: Db,
  input: TvRatingInput,
): Promise<{ id: number; created: boolean }> {
  const market = required(input.market, "market");
  const state = required(input.state, "state").toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) throw new ValidationError(`Unknown state code: ${input.state}`);
  const station = required(input.station, "station");
  const program = required(input.program, "program");
  const dateFrom = required(input.date_from, "date_from");
  const service = required(input.rating_service, "rating_service");
  const source = required(input.source_name, "source_name");
  oneOf(input.date_basis, DATE_BASES, "date_basis");
  oneOf(input.status, RATING_STATUSES, "status");
  if (input.day) oneOf(input.day, DAYS, "day");
  if (!Number.isFinite(input.rating)) throw new ValidationError("rating is required.");

  await db.execute(sql`
    INSERT INTO markets (name, state) VALUES (${market}, ${state})
    ON CONFLICT (name, state, country) DO NOTHING
  `);
  const rows = await db.execute<{ id: number; created: boolean }>(sql`
    INSERT INTO tv_ratings (market_id, station, program, date_from, day, start_time,
                            rating_service, market_label, date_to, date_basis, rating, source_name, status, share, share_calculated, sets_in_use, sets_in_use_calculated, homes, rival_program, rival_station, rival_rating, rival_share, source_url, source_page, scan_key, status_note, notes, end_time)
    SELECT m.id, ${station}, ${program}, ${dateFrom}::date, ${input.day ?? null},
           ${input.start_time ?? null}::time, ${service},
           ${(input.market_label ?? "").trim() || market},
           ${input.date_to ?? dateFrom}::date,
           ${input.date_basis},
           ${input.rating}::numeric,
           ${source},
           ${input.status},
           ${input.share ?? null}::numeric,
           ${input.share_calculated ?? null}::numeric,
           ${input.sets_in_use ?? null}::numeric,
           ${input.sets_in_use_calculated ?? null}::numeric,
           ${input.homes ?? null}::integer,
           ${input.rival_program ?? null},
           ${input.rival_station ?? null},
           ${input.rival_rating ?? null}::numeric,
           ${input.rival_share ?? null}::numeric,
           ${input.source_url ?? null},
           ${input.source_page ?? null},
           ${input.scan_key ?? null},
           ${input.status_note ?? null},
           ${input.notes ?? null},
           ${input.end_time ?? null}::time
      FROM markets m
     WHERE m.name = ${market} AND m.state = ${state} AND m.country = 'US'
    ON CONFLICT ON CONSTRAINT tv_ratings_key DO UPDATE
       SET market_label = EXCLUDED.market_label,
           date_to = EXCLUDED.date_to,
           date_basis = EXCLUDED.date_basis,
           rating = EXCLUDED.rating,
           source_name = EXCLUDED.source_name,
           status = EXCLUDED.status,
           share = EXCLUDED.share,
           share_calculated = EXCLUDED.share_calculated,
           sets_in_use = EXCLUDED.sets_in_use,
           sets_in_use_calculated = EXCLUDED.sets_in_use_calculated,
           homes = EXCLUDED.homes,
           rival_program = EXCLUDED.rival_program,
           rival_station = EXCLUDED.rival_station,
           rival_rating = EXCLUDED.rival_rating,
           rival_share = EXCLUDED.rival_share,
           source_url = EXCLUDED.source_url,
           source_page = EXCLUDED.source_page,
           scan_key = EXCLUDED.scan_key,
           status_note = EXCLUDED.status_note,
           notes = EXCLUDED.notes,
           end_time = EXCLUDED.end_time,
           updated_at = CURRENT_TIMESTAMP
    RETURNING id, (xmax = 0) AS created
  `);
  const row = rows[0];
  if (!row) throw new Error("upsertTvRating returned no row");
  return { id: row.id, created: row.created };
}
