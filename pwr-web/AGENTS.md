<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Database migrations

**Migrations are applied on Frontera, at deploy, by the `pwr-migrate` service.** It runs
`drizzle-kit migrate` from the `tools` image against `pwr-db`, the one database, before the app
starts. A migration reaches it only after it is merged and the commit pinned in gwp_infra
`pwr/docker-compose.yml` moves. Do not apply one by hand from a checkout: `drizzle.config.ts` has
no default database, and `pwr-db` is reachable only inside the stack. A `PreToolUse` hook
(`scripts/check-migrations-committed.sh`) still blocks `db:migrate` while anything under
`lib/db/migrations/` is uncommitted.

**Never run `pnpm db:generate`.** The meta snapshots in `lib/db/migrations/meta/` stop at
`0003_snapshot.json`, so drizzle-kit diffs against that and re-emits every table added since. The
result fails on `auth_account already exists`. Write the `.sql` and the `meta/_journal.json` entry
by hand.

**Pick the `when` value deliberately.** The migrator's only gate is
`max(created_at) < migration.folderMillis` against the newest row in
`drizzle.__drizzle_migrations`. A migration dated at or below that value is skipped in silence,
and a migration already recorded can never re-run. Repair schema drift with a new forward
migration using `CREATE TABLE IF NOT EXISTS`. Check `.claude/worktrees/*` for migration files
another branch has not merged yet before choosing the next number.
