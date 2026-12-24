import { createServer as createHttpServer } from "node:http";
import { createReaderDb } from "@/lib/db/reader";
import { createMcpHandler, type McpAccess } from "@/mcp/http-handler";

// The pwr-research MCP server over Streamable HTTP, for clients that reach it
// across the network: the Showrunner's Desk and Coder agents on Frontera, and
// any client through pwr.xmag.us/mcp.
//
// Stateless: each POST gets its own server and transport, so a restart loses
// nothing and there are no sessions to expire.
//
// Every request to /mcp needs a bearer token. PWR_MCP_TOKEN opens the same
// three tools as the stdio entry in server.ts. PWR_MCP_READ_TOKEN opens the
// read tools in read-server.ts, over the pwr_reader login whose password is
// PWR_READER_PASSWORD. /health answers without a token.

const PORT = Number(process.env.PORT ?? 8080);
const TOKEN = process.env.PWR_MCP_TOKEN ?? "";
const READ_TOKEN = process.env.PWR_MCP_READ_TOKEN ?? "";
const READER_PASSWORD = process.env.PWR_READER_PASSWORD ?? "";

if (TOKEN.length < 32) {
  throw new Error("PWR_MCP_TOKEN must be set to a value of at least 32 characters");
}
if (Boolean(READ_TOKEN) !== Boolean(READER_PASSWORD)) {
  throw new Error("PWR_MCP_READ_TOKEN and PWR_READER_PASSWORD must be set together");
}
if (READ_TOKEN && (READ_TOKEN.length < 32 || READ_TOKEN === TOKEN)) {
  throw new Error(
    "PWR_MCP_READ_TOKEN must be at least 32 characters and differ from PWR_MCP_TOKEN",
  );
}

async function main(): Promise<void> {
  const { db } = await import("@/lib/db/client");
  const access: McpAccess = { write: { token: TOKEN, db } };
  if (READ_TOKEN) {
    // lib/db/client has already refused to load without DATABASE_URL.
    const reader = createReaderDb(process.env.DATABASE_URL as string, READER_PASSWORD);
    access.read = { token: READ_TOKEN, db: reader.db };
  }

  createHttpServer(createMcpHandler(access)).listen(PORT, "0.0.0.0", () => {
    // eslint-disable-next-line no-console
    console.log(
      `pwr-research MCP listening on :${PORT}/mcp, read token ${READ_TOKEN ? "on" : "off"}`,
    );
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("pwr-research MCP server failed:", err);
  process.exit(1);
});
