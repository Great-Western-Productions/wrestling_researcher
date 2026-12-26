# ProWrestling Researcher: building

Instructions for changing the code in this repository: the web app, the
schema, the MCP server and the ingest scripts.

Researching, verifying or entering wrestling history is a separate job with
its own instructions: the `pwr-research` skill at
`.claude/skills/pwr-research/SKILL.md`. Load it before adding or correcting
data, whether through an ingest script, the MCP server or the web forms.

## What the repository is

A pro wrestling history dataset in Postgres, with the tools that fill it and
the app that browses and curates it.

| Path | Holds |
|---|---|
| `pwr-web/` | Next.js 16 + Drizzle app, the schema and its migrations, the MCP server (`pwr-web/mcp/`) |
| `bibliography/` | Python ingest, enrichment and one-off migration scripts, plus their source files (TSV, JSON) |
| `catalog/`, `covers/`, `magazine_downloader/`, `calendar/` | magazine catalog, cover descriptions, archive.org downloads, the content calendar |
| `research/` | loose notes that are not yet a pipeline |
| `scripts/` | repository guards and the titles migration launcher |
| `tests/`, `bibliography/tests/` | Python tests |

`pwr-web/AGENTS.md` holds the Next.js rules and the database migration rules
for work inside `pwr-web/`. Read it before touching the app or the schema:
this Next.js version differs from older ones, and the migration workflow is
manual.

## Where it runs

Everything runs on Frontera, in the Dokploy stack defined by
`docker-compose.yml` at the root of this repository:

| Service | What | Address on the box |
|---|---|---|
| `pwr` | the app (image target `web`) | `http://pwr:3000`, and `https://pwr.xmag.us` on the private name |
| `pwr-mcp` | the MCP server over HTTP (image target `tools`) | `http://pwr-mcp:8080/mcp`, and `https://pwr.xmag.us/mcp` |
| `pwr-migrate` | applies committed migrations at each deploy, then exits | |
| `pwr-db` | Postgres 17, database `wrestling_bibliography`, the one copy of the data | stack-private |

Rules:

- `pwr-db` is the only database. Nothing for the Researcher runs on the Mac;
  the old Mac copy is out of date and unused.
- Never run `bibliography/migrate_to_postgres.py --apply` against a database
  with data in it. Its SQL drops the `public` schema and rebuilds it from the
  SQLite file, which lacks every table added since (titles, reigns, markets,
  territory eras, Substack, auth, the audit log). The script refuses `--apply`
  when the target holds tables.
- Most scripts in `bibliography/` open the SQLite file (`sqlite3`). Only
  `ingest_wwa_world_title.py`, `ingest_wwa_world_tag_title.py`,
  `migrate_titles_reigns.py` and `migrate_titles_tag_support.py` write to
  Postgres. Check which a script opens before running it, and expect a
  SQLite-only script to change nothing the app shows.
- The SQLite file `bibliography/wrestling_bibliography.db` is legacy and
  not deployed.

## Schema and migrations

The schema is `pwr-web/lib/db/schema/tables.ts` and `relations.ts`; migrations
are SQL files in `pwr-web/lib/db/migrations/` with Drizzle's journal in `meta/`.

`pwr-web/AGENTS.md`, "Database migrations", is the workflow. In short:

1. Never run `pnpm db:generate`. The meta snapshots stop at
   `0003_snapshot.json`, so drizzle-kit re-emits every table added since and
   the result fails on the shared database.
2. Edit `tables.ts`, then write the migration `.sql` and its
   `meta/_journal.json` entry by hand. Give the entry a `when` later than the
   newest migration already applied; the migrator skips an older one without
   a word. Check `.claude/worktrees/*` for unmerged migration files before
   choosing the next number. A migration that adds a table also grants SELECT
   on it to `pwr_reader`, or withholds it (`pwr-web/mcp/README.md`, "The
   read-only token").
3. Commit the migration and open a PR. The merge deploys, and the deploy runs
   `pwr-migrate`, which applies it to `pwr-db`. Do not apply a migration by
   hand from a checkout. `scripts/check-migrations-committed.sh` still refuses
   `db:migrate` while migration files are uncommitted.

Do not run `drizzle-kit push` against `pwr-db`: it drops any table
or view the database has and `tables.ts` lacks, which is why the views are
declared there. The three Substack tables (`substack_publications`,
`substack_posts`, `substack_post_sources`) exist by migration
`0010_substack.sql` and are absent from `tables.ts`, so a push would propose
dropping them. Their ingest code is not on `main`.

## The app

- Local development runs against a throwaway Postgres (the integration tests
  start one with Testcontainers); `pwr-db` is reached only on Frontera.
- Reads need no login. Writes need a session: a server action in
  `lib/actions/` starts with `requireSessionOrThrow()`, and a mutating API
  handler under `app/api/` returns 401 when `getSession()` is null. A new
  write path follows the same pattern.
- Accounts are `auth_user` rows; `pnpm tsx scripts/create-user.ts <email>
  <password> [name]` adds one. There is no sign-up form.
- The About page prints `DATABASE_URL`. Keep passwords out of that URL in any
  deployment.

## The MCP server

`pwr-web/mcp/` is a code-mode server: `execute_code` runs a script against
the `pwr` API, `list_api` returns `mcp/types/api.d.ts`, and
`query_sql_readonly` runs one SELECT. Each `execute_code` call writes a row to
`mcp_audit_log`. It runs on Frontera as `pwr-mcp` over Streamable HTTP
(`mcp/http.ts`), with a bearer token on every request to `/mcp`:
`PWR_MCP_TOKEN` opens these tools, and `PWR_MCP_READ_TOKEN` opens the lookup
tools in `mcp/read-server.ts` on the SELECT-only `pwr_reader` login.
`mcp/server.ts` is the first server over stdio, for tests.
`pwr-web/mcp/README.md` has the client registration.

To add a method: implement it in `mcp/api/<namespace>.ts`, register it in
`mcp/api/index.ts`, add its signature to `mcp/types/api.d.ts`, and test it
under `tests/integration/mcp/` or `tests/unit/mcp/`.

Serving the research skill through it is Kaneo WBK-290.

## Tests

```bash
cd pwr-web && pnpm lint                 # biome
cd pwr-web && pnpm test:unit
cd pwr-web && pnpm test:integration     # Testcontainers: needs Docker
python3 -m pytest bibliography/tests/ tests/
```

## Deployment

**A merge to `main` deploys.** Dokploy on Frontera watches this repository and,
when `docker-compose.yml` or anything under `pwr-web/` changes, builds the
images from `pwr-web/Dockerfile`, applies new migrations and restarts what
changed. Nothing is run by hand. A new environment variable goes in the
service's Dokploy env before the merge that needs it.
`frontera/TOWER.md` in gwp_infra, row `pwr/`, documents the service.
