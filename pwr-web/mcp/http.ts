import { timingSafeEqual } from "node:crypto";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "@/mcp/server";

// The pwr-research MCP server over Streamable HTTP, for clients that reach it
// across the network: the Showrunner's Desk and Coder agents on Frontera, and
// any client through pwr.xmag.us/mcp. The tools are the same three as the
// stdio entry in server.ts.
//
// Stateless: each POST gets its own server and transport, so a restart loses
// nothing and there are no sessions to expire.
//
// Every request to /mcp needs `Authorization: Bearer <PWR_MCP_TOKEN>`.
// /health answers without one.

const PORT = Number(process.env.PORT ?? 8080);
const TOKEN = process.env.PWR_MCP_TOKEN ?? "";
if (TOKEN.length < 32) {
  throw new Error("PWR_MCP_TOKEN must be set to a value of at least 32 characters");
}

function authorized(req: IncomingMessage): boolean {
  const header = req.headers.authorization ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(presented);
  const b = Buffer.from(TOKEN);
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

async function main(): Promise<void> {
  const { db } = await import("@/lib/db/client");

  const http = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/health") {
      send(res, 200, { ok: true });
      return;
    }
    if (url.pathname !== "/mcp") {
      send(res, 404, { error: "not found" });
      return;
    }
    if (!authorized(req)) {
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

    const server = createServer(db);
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
  });

  http.listen(PORT, "0.0.0.0", () => {
    // eslint-disable-next-line no-console
    console.log(`pwr-research MCP listening on :${PORT}/mcp`);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("pwr-research MCP server failed:", err);
  process.exit(1);
});
