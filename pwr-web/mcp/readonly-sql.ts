import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

const READONLY_OK = /^\s*(SELECT|WITH)\b/i;
const FORBIDDEN_TOKENS = /;\s*(?!\s*$)/; // any `;` followed by more SQL (defense in depth)

export function textResult(text: string, isError = false) {
  return {
    isError,
    content: [{ type: "text" as const, text }],
  };
}

/**
 * The query_sql_readonly tool. The text checks here do not stop a write inside
 * a WITH query; on the read-only token the pwr_reader login does.
 */
export async function runReadonlySql(db: Db, rawSql: string) {
  const trimmed = rawSql.trim();
  if (!READONLY_OK.test(trimmed)) {
    return textResult(
      "query_sql_readonly only accepts statements starting with SELECT or WITH.",
      true,
    );
  }
  // Strip a single trailing semicolon, then refuse if there are any more.
  const noTrailing = trimmed.replace(/;\s*$/, "");
  if (FORBIDDEN_TOKENS.test(noTrailing)) {
    return textResult("query_sql_readonly rejects multi-statement payloads (chained `;`).", true);
  }
  try {
    const rows = await db.execute(sql.raw(noTrailing));
    return textResult(JSON.stringify(rows, null, 2));
  } catch (err) {
    return textResult(`query failed: ${(err as Error).message}`, true);
  }
}
