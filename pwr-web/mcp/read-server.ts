import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import type * as schema from "@/lib/db/schema";
import { listBooks } from "@/lib/queries/books";
import { listReigns } from "@/lib/queries/reigns";
import { listLaws } from "@/lib/queries/state-laws";
import { listTerritories } from "@/lib/queries/territories";
import { listTvRatings } from "@/lib/queries/tv-ratings";
import { listWrestlers } from "@/lib/queries/wrestlers";
import { runReadonlySql, textResult } from "@/mcp/readonly-sql";

type Db = PostgresJsDatabase<typeof schema>;

const limit = z.number().int().min(1).max(200).default(25).describe("Most rows to return");
const yearFrom = z.number().int().optional();
const yearTo = z.number().int().optional();
const annotations = { readOnlyHint: true, openWorldHint: false };

async function found(load: () => Promise<{ total: number; rows: unknown[] }>) {
  try {
    return textResult(JSON.stringify(await load(), null, 2));
  } catch (err) {
    return textResult(`lookup failed: ${(err as Error).message}`, true);
  }
}

/**
 * The server behind the read-only token. `db` must be the pwr_reader login
 * (lib/db/reader.ts): the tools read, and that login is what enforces it.
 */
export function createReadServer(db: Db): McpServer {
  const server = new McpServer({ name: "pwr-research-read", version: "0.1.0" });

  server.registerTool(
    "find_wrestlers",
    {
      title: "Find real wrestlers",
      description:
        "Search real wrestlers by ring name, legal name or other ring names. " +
        "Returns { total, rows }.",
      inputSchema: { q: z.string().optional(), role: z.string().optional(), limit },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const { rows, total } = await listWrestlers(db, filters);
        return { total, rows: rows.slice(0, limit) };
      }),
  );

  server.registerTool(
    "find_title_reigns",
    {
      title: "Find real title reigns",
      description:
        "Search real championship reigns by title name, holder (wrestler or team) and the " +
        "years a reign spans, in lineage order. Returns { total, rows }.",
      inputSchema: {
        title: z.string().optional(),
        holder: z.string().optional(),
        yearFrom,
        yearTo,
        limit,
      },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const rows = await listReigns(db, filters);
        return { total: rows.length, rows: rows.slice(0, limit) };
      }),
  );

  server.registerTool(
    "find_territories",
    {
      title: "Find real territories",
      description:
        "Search real wrestling territories and promotions by name or headquarters city. " +
        "Returns { total, rows }.",
      inputSchema: { q: z.string().optional(), region: z.string().optional(), limit },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const { rows } = await listTerritories(db, filters);
        return { total: rows.length, rows: rows.slice(0, limit) };
      }),
  );

  server.registerTool(
    "find_books",
    {
      title: "Find wrestling books",
      description:
        "Search the wrestling bibliography by title or author and by year published. " +
        "Returns { total, rows }.",
      inputSchema: { q: z.string().optional(), yearFrom, yearTo, limit },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const { items, total } = await listBooks(db, { ...filters, perPage: limit });
        return { total, rows: items.map(({ book, authors }) => ({ ...book, authors })) };
      }),
  );

  server.registerTool(
    "find_state_laws",
    {
      title: "Find state wrestling laws",
      description:
        "Search state laws, rules, bills and cases on pro wrestling, oldest first. `state` is " +
        "the two-letter postal code. Returns { total, rows }.",
      inputSchema: {
        q: z.string().optional(),
        state: z.string().length(2).toUpperCase().optional(),
        kind: z.enum(["law", "rule", "city", "bill", "case", "opinion"]).optional(),
        yearFrom,
        yearTo,
        limit,
      },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const rows = await listLaws(db, filters);
        return { total: rows.length, rows: rows.slice(0, limit) };
      }),
  );

  server.registerTool(
    "find_tv_ratings",
    {
      title: "Find local TV ratings for wrestling",
      description:
        "Search published local TV ratings for pro wrestling shows by market, station, year and " +
        "show, oldest first. `state` is the two-letter postal code. share_calculated and " +
        "sets_in_use_calculated are worked out and were not printed. Returns { total, rows }.",
      inputSchema: {
        q: z.string().optional(),
        market: z.string().optional(),
        state: z.string().length(2).toUpperCase().optional(),
        station: z.string().optional(),
        status: z.enum(["verified", "verified_in_part", "unverified"]).optional(),
        yearFrom,
        yearTo,
        limit,
      },
      annotations,
    },
    ({ limit, ...filters }) =>
      found(async () => {
        const rows = await listTvRatings(db, filters);
        return { total: rows.length, rows: rows.slice(0, limit) };
      }),
  );

  server.registerTool(
    "query_sql_readonly",
    {
      title: "Run a single read-only SQL statement",
      description:
        "Run one SELECT or WITH query for anything the find tools do not cover, such as " +
        "rankings, factions, territory runs or magazine issues. information_schema.columns " +
        "lists the tables and columns. Returns the rows as JSON.",
      inputSchema: { sql: z.string() },
      annotations,
    },
    ({ sql }) => runReadonlySql(db, sql),
  );

  return server;
}
