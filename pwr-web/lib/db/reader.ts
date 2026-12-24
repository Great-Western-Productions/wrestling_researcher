import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export const READER_ROLE = "pwr_reader";

/**
 * A handle on the same database as `databaseUrl`, signed in as pwr_reader
 * (migration 0018). Postgres refuses its writes and its reads of the auth
 * tables, whatever SQL it is given.
 */
export function createReaderDb(databaseUrl: string, password: string) {
  const client = postgres(databaseUrl, {
    max: 5,
    username: READER_ROLE,
    password,
    connection: { default_transaction_read_only: true, statement_timeout: 15_000 },
  });
  return { db: drizzle(client, { schema }), end: () => client.end() };
}
