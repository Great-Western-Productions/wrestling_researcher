// Runs after the migrations in the pwr-migrate service (docker-compose.yml).
import { setReaderLogin } from "../lib/db/reader-login";

async function main() {
  const password = process.env.PWR_READER_PASSWORD;
  if (!password) {
    console.log("pwr_reader: PWR_READER_PASSWORD is empty, login left as it is");
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const done = await setReaderLogin(databaseUrl, password);
  // The app still starts without the role; only the read-only token is off.
  console.log(done ? "pwr_reader: login set" : "pwr_reader: WARNING, the role does not exist");
}

main().catch((error: unknown) => {
  // The code alone: a full error can carry the statement.
  console.error("pwr_reader: failed", (error as { code?: string }).code ?? "");
  process.exit(1);
});
