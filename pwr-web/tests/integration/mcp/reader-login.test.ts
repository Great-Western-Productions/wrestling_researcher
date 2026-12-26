import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createReaderDb } from "@/lib/db/reader";
import { setReaderLogin } from "@/lib/db/reader-login";
import { closeTestDb, getTestDb } from "../../helpers/db";

const url = () => process.env.PWR_TEST_DATABASE_URL!;

async function loginAs(password: string) {
  const reader = createReaderDb(url(), password);
  try {
    const rows = await reader.db.execute<{ who: string }>(sql`SELECT current_user::text AS who`);
    return rows[0]!.who;
  } finally {
    await reader.end();
  }
}

afterAll(async () => {
  await getTestDb().execute(sql`ALTER ROLE pwr_reader NOLOGIN PASSWORD NULL`);
  await closeTestDb();
});

describe("setReaderLogin", () => {
  it("turns the login on, including a password with quotes", async () => {
    expect(await setReaderLogin(url(), "it's a \\ test")).toBe(true);
    expect(await loginAs("it's a \\ test")).toBe("pwr_reader");
  });

  it("replaces the password when it runs again", async () => {
    await setReaderLogin(url(), "second-value");
    expect(await loginAs("second-value")).toBe("pwr_reader");
    await expect(loginAs("it's a \\ test")).rejects.toThrow();
  });
});
