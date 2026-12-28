import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { type TvRatingInput, upsertTvRating } from "@/lib/db-ops/tv-ratings";
import { listTvRatings, type TvRatingFilters } from "@/lib/queries/tv-ratings";

type Db = PostgresJsDatabase<typeof schema>;

export const tvRatings = {
  find: (db: Db, filters?: TvRatingFilters) => listTvRatings(db, filters ?? {}),
  upsert: (db: Db, input: TvRatingInput) => upsertTvRating(db, input),
};
