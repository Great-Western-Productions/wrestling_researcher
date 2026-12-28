import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, describe, expect, it } from "vitest";
import { createServer } from "@/mcp/server";
import { closeTestDb, withTx } from "../../helpers/db";

afterAll(closeTestDb);

type Tx = Parameters<Parameters<typeof withTx>[0]>[0];

async function execute(db: Tx, code: string): Promise<string> {
  const server = createServer(db);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const result = await client.callTool({ name: "execute_code", arguments: { code } });
  await client.close();
  return (result.content as Array<{ text?: string }>)[0]?.text ?? "";
}

describe("tvRatings on the MCP server", () => {
  it("finds ratings by filter", async () => {
    await withTx(async (tx) => {
      const text = await execute(
        tx,
        `const rows = await pwr.tvRatings.find({ state: "OR" });
         return "found:" + rows.map((r) => r.station + " " + r.rating).join(",");`,
      );
      expect(text).toContain("found:KOIN 15.2,KOIN 17.3");
    });
  });

  it("finds every rating when called with no filter", async () => {
    await withTx(async (tx) => {
      const text = await execute(tx, `return "n:" + (await pwr.tvRatings.find()).length;`);
      expect(text).toContain("n:144");
    });
  });

  it("adds a rating, then replaces it", async () => {
    await withTx(async (tx) => {
      const text = await execute(
        tx,
        `const row = { market: "Lubbock", state: "TX", station: "KCBD", program: "Wrestling",
           date_from: "1962-03-03", date_basis: "broadcast", day: "Sat", start_time: "22:30",
           rating: 14.2, rating_service: "ARB", source_name: "Test report", status: "unverified" };
         const first = await pwr.tvRatings.upsert(row);
         const again = await pwr.tvRatings.upsert({ ...row, rating: 15 });
         const [saved] = await pwr.tvRatings.find({ market: "Lubbock" });
         return [first.created, again.created, first.id === again.id, saved.rating].join("/");`,
      );
      expect(text).toContain("true/false/true/15");
    });
  });
});
