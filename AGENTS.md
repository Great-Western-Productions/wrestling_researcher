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
| `launchd/` | the Mac's dev server and ngrok agents |

`pwr-web/AGENTS.md` holds the Next.js rules and the database migration rules
for work inside `pwr-web/`. Read it before touching the app or the schema:
this Next.js version differs from older ones, and the migration workflow is
manual.

## Databases

There are three copies of the data, and they are not equal.

| Copy | Where | Role |
|---|---|---|
| Postgres 17 `wrestling_bibliography` | the Mac, `localhost:5432` | The copy writes go to. Ingest scripts, the MCP server and the dev app use it. |
| Postgres 17 in the `pwr-db` container | Frontera, behind `https://pwr.xmag.us` and `http://pwr:3000` | A read copy for the Showrunner's Desk, Coder agents and browsing away from the Mac |
| SQLite `bibliography/wrestling_bibliography.db` | the Mac, gitignored | Legacy. Older scripts still read and write it. |

Rules:

- Write to the Mac's Postgres. A write made on Frontera is lost at the next
  refresh.
- Frontera is refreshed from the Mac by `pwr/move-data.sh --frontera --replace`
  in `~/src/gwp_infra`. It replaces the whole database there, schema included,
  and keeps a dump of what it replaced in `~/backups/pwr`. It also brings the
  Mac's `auth_user` rows, so a password set only on Frontera reverts.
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
- Every worktree on the Mac shares the one local database.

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
   choosing the next number.
3. Commit the migration, then `pnpm db:migrate`, then push. A repository hook
   (`scripts/check-migrations-committed.sh`) refuses `db:migrate` while
   migration files are uncommitted, because the shared database would move
   ahead of every branch.
4. Frontera runs no migrations. A schema change reaches it with the next
   refresh.

Do not run `drizzle-kit push` against the shared database: it drops any table
or view the database has and `tables.ts` lacks, which is why the views are
declared there. The three Substack tables (`substack_publications`,
`substack_posts`, `substack_post_sources`) exist by migration
`0010_substack.sql` and are absent from `tables.ts`, so a push would propose
dropping them. Their ingest code is not on `main`.

## The app

- Dev server: `pnpm dev` in `pwr-web/` on `127.0.0.1:5150`, kept running on the
  Mac by `launchd/com.gwp.wrestling-researcher.plist`.
- Reads need no login. Writes need a session: a server action in
  `lib/actions/` starts with `requireSessionOrThrow()`, and a mutating API
  handler under `app/api/` returns 401 when `getSession()` is null. A new
  write path follows the same pattern.
- Accounts are `auth_user` rows; `pnpm tsx scripts/create-user.ts <email>
  <password> [name]` adds one. There is no sign-up form.
- The About page prints `DATABASE_URL`. Keep passwords out of that URL in any
  deployment.

## The MCP server

`pwr-web/mcp/` is a code-mode server over stdio: `execute_code` runs a script
against the `pwr` API, `list_api` returns `mcp/types/api.d.ts`, and
`query_sql_readonly` runs one SELECT. Each `execute_code` call writes a row to
`mcp_audit_log`. `pwr-web/mcp/README.md` has the run and register commands.

To add a method: implement it in `mcp/api/<namespace>.ts`, register it in
`mcp/api/index.ts`, add its signature to `mcp/types/api.d.ts`, and test it
under `tests/integration/mcp/` or `tests/unit/mcp/`.

The server is not in the Frontera image. Serving the research skill through it
is Kaneo WBK-290.

## Tests

```bash
cd pwr-web && pnpm lint                 # biome
cd pwr-web && pnpm test:unit
cd pwr-web && pnpm test:integration     # Testcontainers: needs Docker
python3 -m pytest bibliography/tests/ tests/
```

## Deployment

Frontera builds the app from a commit of this repository pinned in
`pwr/docker-compose.yml` in `Great-Western-Productions/gwp_infra`, with the
Dockerfile inline there. A merge here changes nothing on Frontera until that
pin moves. `frontera/TOWER.md` in gwp_infra, row `pwr/`, documents the service.
