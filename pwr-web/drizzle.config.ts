import { defineConfig } from "drizzle-kit";

// No default: the only database is pwr-db on Frontera, and migrations run
// there from the `tools` image at deploy (gwp_infra pwr/docker-compose.yml).
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set");

export default defineConfig({
  schema: "./lib/db/schema/index.ts",
  out: "./lib/db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: databaseUrl },
  introspect: { casing: "preserve" },
  verbose: true,
  strict: true,
});
