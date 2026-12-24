import postgres from "postgres";
import { READER_ROLE } from "./reader";

/**
 * Give pwr_reader (migration 0018) its login and password. Runs at each deploy
 * after the migrations, so the role always matches the password pwr-mcp holds.
 * Returns false when the role is absent: a dump restored onto a fresh Postgres
 * records 0018 as applied without bringing the role.
 */
export async function setReaderLogin(databaseUrl: string, password: string): Promise<boolean> {
  const client = postgres(databaseUrl, { max: 1 });
  try {
    const role = await client`SELECT 1 FROM pg_roles WHERE rolname = ${READER_ROLE}`;
    if (role.length === 0) return false;
    // ALTER ROLE takes no bind parameter, so Postgres quotes the value. The
    // settings keep the statement out of the server log.
    const [row] = await client<{ statement: string }[]>`
      SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', ${READER_ROLE}::text, ${password}::text)
        AS statement`;
    await client.begin(async (tx) => {
      await tx`SET LOCAL log_statement = 'none'`;
      await tx`SET LOCAL log_min_error_statement = 'panic'`;
      await tx.unsafe(row!.statement);
    });
    return true;
  } finally {
    await client.end();
  }
}
