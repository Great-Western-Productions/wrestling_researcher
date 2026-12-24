import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { createReadServer } from "@/mcp/read-server";
import { createServer } from "@/mcp/server";

type Access = { token: string; db: PostgresJsDatabase<typeof schema> };

export type McpAccess = {
  /** The full server: execute_code, list_api, query_sql_readonly. */
  write: Access;
  /** The read tools, on the pwr_reader login. Absent: no token opens them. */
  read?: Access;
};

function presents(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization ?? "";
  const a = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

/** Handles /mcp and /health. The bearer token decides which server answers. */
export function createMcpHandler({ write, read }: McpAccess) {
  function serverFor(req: IncomingMessage): McpServer | undefined {
    if (presents(req, write.token)) return createServer(write.db);
    if (read && presents(req, read.token)) return createReadServer(read.db);
    return undefined;
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/health") {
      send(res, 200, { ok: true });
      return;
    }
    if (url.pathname !== "/mcp") {
      send(res, 404, { error: "not found" });
      return;
    }
    const server = serverFor(req);
    if (!server) {
      send(res, 401, { error: "unauthorized" });
      return;
    }
    if (req.method !== "POST") {
      // Stateless mode keeps no stream open for server-initiated messages.
      send(res, 405, { error: "method not allowed" });
      return;
    }

    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      send(res, 400, { error: "invalid JSON body" });
      return;
    }

    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("pwr-research MCP request failed:", err);
      if (!res.headersSent) send(res, 500, { error: "internal error" });
    }
  };
}
