import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReaderDb } from "@/lib/db/reader";
import { createMcpHandler } from "@/mcp/http-handler";
import { closeTestDb, getTestDb } from "../../helpers/db";

const WRITE_TOKEN = "w".repeat(40);
const READ_TOKEN = "r".repeat(40);
const READER_PASSWORD = "reader-test-password";

// Everything in `public` the read-only login must not see. A new table that is
// neither granted to pwr_reader nor listed here fails the coverage test below.
const WITHHELD = [
  "auth_account",
  "auth_session",
  "auth_user",
  "auth_verification_token",
  "mcp_audit_log",
];

let http: Server;
let url: URL;
let reader: ReturnType<typeof createReaderDb>;
let wrestlerId: number;

type TextResult = { isError?: boolean; content: Array<{ text: string }> };

async function withClient<T>(token: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

async function callRead(name: string, args: Record<string, unknown>): Promise<TextResult> {
  return withClient(
    READ_TOKEN,
    async (c) => (await c.callTool({ name, arguments: args })) as unknown as TextResult,
  );
}

const query = (statement: string) => callRead("query_sql_readonly", { sql: statement });

async function rowsFrom(name: string, args: Record<string, unknown>) {
  const result = await callRead(name, args);
  expect(result.isError, result.content[0]?.text).toBeFalsy();
  return JSON.parse(result.content[0]!.text) as { total: number; rows: Record<string, unknown>[] };
}

beforeAll(async () => {
  const db = getTestDb();
  // lib/db/reader-login.ts does this at each deploy.
  await db.execute(sql.raw(`ALTER ROLE pwr_reader LOGIN PASSWORD '${READER_PASSWORD}'`));
  const w = await db.execute<{ id: number }>(sql`
    INSERT INTO wrestlers (primary_ring_name) VALUES ('Zz Reader Test') RETURNING id`);
  wrestlerId = w[0]!.id;
  const t = await db.execute<{ id: number }>(sql`
    INSERT INTO titles (name) VALUES ('Zz Reader Title') RETURNING id`);
  await db.execute(sql`
    INSERT INTO reigns (title_id, wrestler_id, sequence_order, start_date, end_date)
    VALUES (${t[0]!.id}, ${wrestlerId}, 1, '1971-03-01', '1973-05-01')`);
  await db.execute(sql`INSERT INTO territories (name) VALUES ('Zz Reader Territory')`);

  reader = createReaderDb(process.env.PWR_TEST_DATABASE_URL!, READER_PASSWORD);
  http = createHttpServer(
    createMcpHandler({
      write: { token: WRITE_TOKEN, db },
      read: { token: READ_TOKEN, db: reader.db },
    }),
  );
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  url = new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`);
});

afterAll(async () => {
  await new Promise((resolve) => (http ? http.close(resolve) : resolve(undefined)));
  await reader?.end();
  const db = getTestDb();
  await db.execute(sql`DELETE FROM reigns WHERE wrestler_id = ${wrestlerId}`);
  await db.execute(sql`DELETE FROM titles WHERE name = 'Zz Reader Title'`);
  await db.execute(sql`DELETE FROM territories WHERE name = 'Zz Reader Territory'`);
  await db.execute(sql`DELETE FROM wrestlers WHERE id = ${wrestlerId}`);
  await db.execute(sql`ALTER ROLE pwr_reader NOLOGIN PASSWORD NULL`);
  await closeTestDb();
});

describe("tokens", () => {
  it("lists only read tools for the read token", async () => {
    const { tools } = await withClient(READ_TOKEN, (c) => c.listTools());
    expect(tools.map((t) => t.name).sort()).toEqual([
      "find_books",
      "find_state_laws",
      "find_territories",
      "find_title_reigns",
      "find_tv_ratings",
      "find_wrestlers",
      "query_sql_readonly",
    ]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("refuses execute_code with the read token", async () => {
    const refused = await callRead("execute_code", { code: "return 1" }).then(
      (r) => r.isError === true,
      () => true,
    );
    expect(refused).toBe(true);
  });

  it("keeps the three tools for the existing token", async () => {
    const { tools } = await withClient(WRITE_TOKEN, (c) => c.listTools());
    expect(tools.map((t) => t.name).sort()).toEqual([
      "execute_code",
      "list_api",
      "query_sql_readonly",
    ]);
  });

  it.each(["", "x", "x".repeat(40)])("answers 401 to token %j", async (token) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(res.status).toBe(401);
  });

  it("answers 401 to the read token when no read access is configured", async () => {
    const bare = createHttpServer(
      createMcpHandler({ write: { token: WRITE_TOKEN, db: getTestDb() } }),
    );
    await new Promise<void>((resolve) => bare.listen(0, "127.0.0.1", resolve));
    const port = (bare.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${READ_TOKEN}` },
      body: "{}",
    });
    expect(res.status).toBe(401);
    await new Promise((resolve) => bare.close(resolve));
  });
});

describe("the pwr_reader login", () => {
  it("refuses a DELETE inside a WITH query", async () => {
    const result = await query(
      `WITH d AS (DELETE FROM wrestlers WHERE id = ${wrestlerId} RETURNING id) SELECT * FROM d`,
    );
    expect(result.isError).toBe(true);
    const left = await getTestDb().execute(sql`SELECT 1 FROM wrestlers WHERE id = ${wrestlerId}`);
    expect(left.length).toBe(1);
  });

  it("holds no write privilege, even outside a read-only transaction", async () => {
    await expect(
      reader.db.transaction(
        (tx) => tx.execute(sql`UPDATE wrestlers SET notes = 'x' WHERE id = ${wrestlerId}`),
        { accessMode: "read write" },
      ),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });

  it("cannot switch to the owner's role", async () => {
    const owner = await getTestDb().execute<{ u: string }>(sql`SELECT current_user AS u`);
    const result = await query(`SELECT set_config('role', '${owner[0]!.u}', false)`);
    expect(result.isError).toBe(true);
  });

  it.each(WITHHELD)("cannot read %s", async (table) => {
    const result = await query(`SELECT * FROM ${table}`);
    expect(result.isError).toBe(true);
  });

  it("can read every other table and view in public", async () => {
    const rows = await getTestDb().execute<{ name: string }>(sql`
      SELECT c.relname AS name FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p')
         AND NOT has_table_privilege('pwr_reader', c.oid, 'SELECT')
       ORDER BY 1`);
    expect(rows.map((r) => r.name)).toEqual(WITHHELD);
  });
});

describe("lookup tools", () => {
  it("finds a wrestler by name", async () => {
    const { rows } = await rowsFrom("find_wrestlers", { q: "zz reader" });
    expect(rows.map((r) => r.id)).toEqual([wrestlerId]);
  });

  it("finds title reigns by holder and by title", async () => {
    for (const args of [{ holder: "zz reader" }, { title: "zz reader title" }]) {
      const { rows } = await rowsFrom("find_title_reigns", args);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ title_name: "Zz Reader Title", start_date: "1971-03-01" });
    }
  });

  it("matches a reign to the years it spans", async () => {
    const count = async (yearFrom: number, yearTo: number) =>
      (await rowsFrom("find_title_reigns", { holder: "zz reader", yearFrom, yearTo })).rows.length;
    expect(await count(1972, 1972)).toBe(1);
    expect(await count(1974, 1980)).toBe(0);
    expect(await count(1960, 1970)).toBe(0);
  });

  it("finds territories, books and state laws, and honors limit", async () => {
    expect((await rowsFrom("find_territories", { q: "zz reader" })).rows).toHaveLength(1);
    expect((await rowsFrom("find_books", { q: "zz no such book" })).rows).toEqual([]);
    const laws = await rowsFrom("find_state_laws", { limit: 2 });
    expect(laws.rows).toHaveLength(2);
    expect(laws.total).toBeGreaterThan(2);
  });
});
