# pwr-research MCP server (Code Mode)

An MCP server that lets an LLM add data, dedup data, and add/merge
wrestlers, books, territories, and pending-wrestler records against the
`pwr-web` Postgres database.

Built in **Code Mode** style (Cloudflare): instead of exposing dozens of
narrowly-scoped MCP tools, it exposes a single `execute_code` tool that
runs the model's TypeScript inside a `node:worker_threads` sandbox. The
worker has no DB handle of its own — every `pwr.<ns>.<method>(...)` call
crosses an RPC boundary back to the host, which runs it through Drizzle.

## What's in here

```
mcp/
  server.ts                  # MCP entry: registers execute_code, list_api, query_sql_readonly
  read-server.ts             # the read-only token's tools
  readonly-sql.ts            # query_sql_readonly, shared by both servers
  http.ts                    # HTTP entry: reads the tokens from env
  http-handler.ts            # picks the server from the bearer token
  sandbox/
    host.ts                  # esbuild transpile → worker → RPC dispatch → audit log
    worker.js                # CJS worker: runs user JS with the `pwr` Proxy injected
  api/
    index.ts                 # REGISTRY: "namespace.method" -> async (db, ...args) => result
    wrestlers.ts             # mergeInto, findDuplicateCandidates
    books.ts                 # mergeBooks (port of tests/test_book_merge.py)
    territories.ts           # upsertByCagematch (port of merge_cagematch_promotions.py)
    pending-wrestlers.ts     # list, resolveTo, promote
    dedup.ts                 # normalizeName + WRatio-equivalent fuzzy()
  types/api.d.ts             # Hand-curated TS surface doc returned by list_api
```

## Tools

With `PWR_MCP_TOKEN` the server has three tools, and `execute_code` is the main one.

### `execute_code({ code, dryRun?, timeoutMs? })`

Run TypeScript in the sandbox. The body is wrapped as
`(async (pwr, console) => { ... })`, so top-level `await` and `return` are
fine. Returns `{ returnValue, stdout, stderr, rpcCalls, durationMs, rolledBack }`.

`dryRun: true` opens a Postgres transaction around all DB writes and rolls
it back at the end — perfect for previewing a merge.

### `list_api()`

Returns the contents of `mcp/types/api.d.ts`. Read this first to see what
methods are available on `pwr`. Calling this once per session is enough.

### `query_sql_readonly({ sql })`

Single-statement escape hatch for ad-hoc SELECT/WITH queries. Rejects
anything that isn't a single read-only statement.

## Where it runs

On Frontera, as the `pwr-mcp` service in the Researcher stack
(`docker-compose.yml` at the repository root), from the `tools` target of `pwr-web/Dockerfile`.
`mcp/http.ts` serves Streamable HTTP, stateless, at `/mcp`:

| From                                                       | URL                       |
| ---------------------------------------------------------- | ------------------------- |
| containers on Frontera (`dokploy-network`, `coder-agents`) | `http://pwr-mcp:8080/mcp` |
| the house and the tailnet                                  | `https://pwr.xmag.us/mcp` |

Every request to `/mcp` needs a bearer token; `/health` answers without one. The
token decides which tools the client gets:

| Token                | Tools                                            | Postgres login |
| -------------------- | ------------------------------------------------ | -------------- |
| `PWR_MCP_TOKEN`      | `execute_code`, `list_api`, `query_sql_readonly` | the owner      |
| `PWR_MCP_READ_TOKEN` | the `find_*` lookups, `query_sql_readonly`       | `pwr_reader`   |

Both live in Dokploy env for the stack.

`mcp/server.ts` is the first server over stdio, used by the tests.

## The read-only token

`mcp/read-server.ts` has the tools: `find_wrestlers`, `find_title_reigns`,
`find_territories`, `find_books`, `find_state_laws`, `find_tv_ratings` and `query_sql_readonly`.
The find tools return `{ total, rows }` and take a `limit` (25 by default, 200
at most).

Migration 0018 creates the `pwr_reader` role with SELECT on the `public` tables
and views, except the `auth_*` tables and `mcp_audit_log`. Postgres refuses its
writes, including a DELETE inside a WITH query, which the text check in
`query_sql_readonly` lets through. The `lake` schema is closed to it.

Each deploy gives the role its login: `pwr-migrate` runs
`scripts/set-reader-login.ts` after the migrations, with `PWR_READER_PASSWORD`
from the Dokploy env. `pwr-mcp` signs in with the same value. Its startup fails
when only one of `PWR_READER_PASSWORD` and `PWR_MCP_READ_TOKEN` (32 characters or
more) is set.

A migration that adds a table must also grant SELECT on it to `pwr_reader`, or
the table goes in `WITHHELD` in `tests/integration/mcp/read-token.test.ts`. That
test fails until one is done.

## Register with Claude Code

```sh
claude mcp add --transport http pwr-research https://pwr.xmag.us/mcp \
  --header "Authorization: Bearer $PWR_MCP_TOKEN"
```

Then ask the agent something like _"find duplicate candidates for Ric Flair
and report without merging"_: it should call `list_api`, then write a short
Code-Mode script.

For a client that must not change the data, such as a GWA session, use the
read-only token:

```sh
claude mcp add --transport http pwr-research-read https://pwr.xmag.us/mcp \
  --header "Authorization: Bearer $PWR_MCP_READ_TOKEN"
```

## Safety

- The worker has no DB handle, no `process.env`, no filesystem access. The
  only capability is the RPC bridge to the host.
- Hard timeout (default 30s) terminates runaway scripts via
  `worker.terminate()`.
- Every execution writes one `mcp_audit_log` row (`code_excerpt`, `dry_run`,
  `result_status`, `rpc_calls` JSON, `error_message`). Run
  `pwr.audit.recent()` from inside a script to inspect history.
- `dryRun: true` is the way to preview merges. The audit row still gets
  written (outside the rolled-back transaction).

## Adding a new API method

1. Implement `(db, ...args) => Promise<unknown>` in the right `mcp/api/*.ts`.
2. Add an entry to `REGISTRY` in `mcp/api/index.ts`.
3. Add the TS signature to `mcp/types/api.d.ts` so the model can find it.
4. Write tests under `tests/integration/mcp/` or `tests/unit/mcp/`.

The MCP tool surface stays at three — new methods only show up inside
`pwr` and via `list_api`.
