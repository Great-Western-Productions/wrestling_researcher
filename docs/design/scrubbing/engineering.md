# Scrubbing: engineering breakdown

Kaneo WBK-374. Covers items 9 to 12 in "Order of work" of
`docs/design/datalake.md`, section "Scrubbing: claims, verification,
provenance". Written against `main` at `ce83bcf` on 2026-12-07.

## Dependencies this plan assumes

Items 2 to 8 (WBK-294 to WBK-300) are unbuilt. This plan assumes they deliver
the following. Where one lands another way, the items below change at the
points that name it.

| Task | Design item | Assumed to deliver |
|---|---|---|
| WBK-294 | 2 | Buckets `pw-raw`, `pw-curated`; Silo user `pw-lake` |
| WBK-295 | 3 | Magazine PDFs copied into `pw-raw` |
| WBK-297 | 5 | Schema `lake` with `lake.objects` and `lake.derivatives`, declared in `tables.ts` with `pgSchema("lake")` so the Testcontainers migrator builds them; a `pwr-lake` worker service built from `pwr-web/Dockerfile`, running a TypeScript entry point (for example `lake/worker.ts`) with an S3 client for Silo and `poppler-utils` installed for `pdfinfo` |
| WBK-298 | 6 | The `/lake` route group, and a server-side Silo helper (for example `lib/lake/silo.ts`) that reads an object and hands the browser either a short-lived signed URL or a proxied response |
| WBK-300 | 8 | The `videos` table and a video player component |

## What exists today

| Path | What it is | Role in scrubbing |
|---|---|---|
| `pwr-web/app/wrestler/[id]/page.tsx` | Wrestler record page: fact table, territory runs, a "Sources" list from `wrestler_book_citations` | Gains provenance links (11a). Shows no reigns today, so 11a adds a reigns section. |
| `pwr-web/app/territory/[id]/page.tsx` | Territory page with its runs | Gains provenance links on runs (11a) |
| `pwr-web/app/pending/[id]/page.tsx` | Two-pane page with a server action bound to the row id and a full wrestler `<select>` | Pattern for the claim form (10c) |
| `pwr-web/app/periodicals/page.tsx` | Periodical list. No issue page exists. | Magazine citations link to the scrubbing page, since no issue page exists to link to |
| `pwr-web/lib/actions/entities.ts`, `merge.ts` | Server actions: `requireSessionOrThrow()`, a db-op call, `revalidatePath`, `redirect` | New `lib/actions/citations.ts` follows the same shape |
| `pwr-web/lib/db-ops/runs.ts` (`insertRun`), `wrestlers.ts` (`insertWrestler`, `mergeWrestlers`) | Write paths for runs and wrestlers; `mergeWrestlers` repoints a fixed list of tables | Called by verify (10c). The merge list gains `citations` (10a). |
| `pwr-web/lib/db-ops/wrestlers.ts` `addCitation`, `app/api/wrestlers/[id]/citations/route.ts`, table `wrestler_book_citations` | Book-and-page citations for a wrestler | Unchanged. A separate record from the new `citations`; both appear under a record's sources. |
| `pwr-web/lib/auth/require-session.ts`, `middleware.ts`, `auth.ts` | Session checks; the middleware attaches the session and blocks no route; JWT sessions with no `session` callback | Every new write path calls `requireSessionOrThrow()` or `getSession()`. The session carries name and email but no user id (see risk 7). |
| `pwr-web/lib/db/schema/tables.ts` | `research_sources` (`url` NOT NULL and unique, no class), `reigns` (`sequence_order` NOT NULL, unique per title; dates as text with precision), `wrestler_territory_runs`, `titles`, view `v_wrestler_title_history` (no reign id column) | `research_sources` gains `class`; new `citations`; reign and run writes in 10c and 10d |
| `pwr-web/lib/db/migrations/` | Hand-written SQL through `0010_substack.sql`, journal `when` 1786320000000 | One migration in 10a, one in 12a |
| `pwr-web/tests/helpers/db.ts`, `global-setup.ts` | `withTx` rollback helper; Postgres 17 Testcontainer with every migration applied | Integration tests for each db-op below |
| `pwr-web/tests/integration/auth/api-gating.test.ts` | Mocks `@/auth` to test the 401 path of a route | Pattern for testing that the new actions refuse a missing session |
| `pwr-web/vitest.config.ts` | Unit project runs in `node`, no DOM | Client-side selection logic is tested as pure functions; DOM behavior is checked by hand |
| `pwr-web/mcp/api/index.ts`, `mcp/types/api.d.ts` | MCP method registry | Gains `citations.propose` (12a) |
| `pwr-web/Dockerfile` | Targets `web` and `tools` on `node:26.14.0-bookworm-slim`; no apt packages | OCR packages go into whichever image runs `pwr-lake` |
| `pwr-web/components/Masthead.tsx` | The one client component; `package.json` has no client-side libraries | `SelectableText` and `ClaimForm` are the second and third |
| `bibliography/ingest_wwa_world_title.py`, `ingest_wwa_world_tag_title.py` | Postgres writers whose data is typed into the script from a Cagematch page captured 2026-04-28; no capture file is kept | Candidates for 12b, which needs a capture to cite |

## Decisions that keep it small

- **No PDF renderer in the browser.** Frontera renders each PDF page to a
  JPEG with poppler's `pdftoppm`. The browser shows an `<img>`, so pdf.js is
  unneeded.
- **Text comes from the PDF first, OCR second.** `pdftotext -bbox-layout`
  extracts the text layer a PDF already carries, with a box per word. A page
  with no text layer goes through `tesseract <page.jpg> - tsv`, which also
  gives a box per word. Both are written to the same JSON.
- **Selection maps to offsets through one span per word.** Over the page
  image sits a layer of transparent `<span>` elements, one per word, each
  positioned by its box in percent units and carrying its `[start, end)` in
  the page text. The browser's own text selection works across them. On
  mouseup the range is snapped to whole words: start of the first selected
  word, end of the last. No selection library.
- **Offsets are JavaScript string indices over NFC-normalized text**, and
  only TypeScript code computes them. Python callers (12b) send a quote
  through MCP and the server computes the range.
- **A sweeper asks the model for the quote, never for offsets.** `findQuote`
  locates the quote in the page text and returns the range. No match, and
  the proposal is discarded. This satisfies the design's rule that a quote
  must occur at its range.
- **A text layer file is never overwritten.** Keys carry a version; a rerun
  writes a new derivative row, and older citations keep the `derivative_id`
  they were made against.
- **Provenance is per row.** A citation points at one dataset row
  (`target_table`, `target_id`); the keys of its `says` name the fields it
  supports. Per-field links can follow if row level proves too coarse.

Text layer files for a magazine:

```
pw-curated/pages/v1/<object-id>/<page>.jpg      150 dpi JPEG
pw-curated/text/v1/<object-id>/<page>.json
  { "page": 12, "width": 1275, "height": 1650,      -- image pixels
    "source": "pdftotext" | "tesseract",
    "text": "...",                                  -- NFC
    "words": [[start, end, x, y, w, h], ...] }      -- boxes in image pixels
```

One `lake.derivatives` row per object per purpose (`page-images`,
`text-layer`), with `key` set to the prefix. `citations.locator` is
`{ page, start, end }` into that page's `text`.

## Work items in build order

The magazine path runs end to end first (9a through 12a); video transcripts
and web pages follow. Item numbers carry the design's item number and a
letter.

### 9a. Page images and text for magazine PDFs (M)

Depends on WBK-297.

- Touches: `pwr-web/Dockerfile` (apt `tesseract-ocr tesseract-ocr-eng` in the
  image that runs `pwr-lake`, beside the poppler it already has);
  `pwr-web/lib/lake/text-layer.ts` (new: types, `normalize`, `quoteAt`,
  `findQuote`, shared by the app and the worker);
  `pwr-web/lake/text/pdftotext.ts` and `tesseract.ts` (new: parse
  `-bbox-layout` XHTML and Tesseract TSV into the JSON above, scaling boxes
  to image pixels); `pwr-web/lake/steps/magazine-text.ts` (new worker step:
  for each kept PDF object with no `text-layer` derivative, render pages,
  extract or OCR each page, upload, insert the two derivative rows).
- Libraries: none from npm. The `-bbox-layout` output is a fixed
  one-word-per-line XHTML format, parsed with a regular expression.
- Tests: unit tests for both parsers against fixture output from one page
  (`tests/fixtures/lake/`); unit tests for `findQuote` covering a quote that
  occurs twice, a quote that differs in whitespace or line breaks, and NFC
  input. One integration test of the step with Silo and the shell calls
  injected, asserting the derivative rows. By hand: build the image, run the
  step on three PDFs (an archive.org scan with a text layer, one without,
  one two-column page), and compare the JSON with the page.

### 10a. `citations`, `research_sources.class`, db-ops (S)

Depends on WBK-297. Can be built beside 9a.

- Touches: `tables.ts` and `relations.ts`; `migrations/00NN_citations.sql`
  and its `_journal.json` entry; `lib/db-ops/citations.ts` (new:
  `insertCitation`, `dismissCitation`, `listForObject`);
  `lib/db-ops/wrestlers.ts` (`mergeWrestlers` repoints citations where
  `target_table = 'wrestlers'`); `auth.ts` (a `session` callback that copies
  `token.sub` into `session.user.id`, for `verified_by`).
- Schema: `research_sources.class text` with a check for `primary` or
  `secondary`, null for existing rows. `citations` as in the design, with
  `source_id` and `verified_by` as foreign keys (`research_sources`,
  `auth_user`), `object_id` and `derivative_id` as foreign keys into `lake`,
  `status` and `target_table` under check constraints (`wrestlers`,
  `wrestler_territory_runs`, `reigns` to start), `created_at`, `says_key`
  from `statementKey(says)` (architecture section 3), and indexes on
  `(object_id, status)`, `(target_table, target_id)` and the partial unique
  `(derivative_id, locator, says_key)` for proposals.
- `insertCitation` takes the page text as an argument and refuses a quote
  that differs from `quoteAt(text, locator)`, so the db-op tests run without
  Silo.
- Tests: integration (`withTx`): insert accepts a matching quote and refuses
  a mismatch; dismiss sets the status; `mergeWrestlers` moves a wrestler
  citation to the survivor; a schema test that the check constraints hold.

### 10b. Scrubbing list and magazine page view, read-only (M)

Depends on 9a, 10a, WBK-298.

- Touches: `app/lake/scrub/page.tsx` (files with unverified citations,
  grouped by object and by source, with counts);
  `app/lake/scrub/[objectId]/page.tsx` (header with the object's Silo key,
  SHA-256, original URL and capture date; page navigation by `?page=`; image
  and word layer on the left; this page's citations on the right);
  `components/SelectableText.tsx` (new client component, positioned mode for
  page images); `lib/lake/selection.ts` (new, pure: selected word indices to
  `{ start, end, quote }`, and citation ranges to per-word highlight
  classes); `lib/queries/scrub.ts`; `app/globals.css` (one color for
  unverified, one for verified).
- Images reach the browser by the route WBK-298 chose. The page JSON is
  fetched server-side in the page component.
- Sign-in: the page is readable without a session, since record pages link
  to it (11a). The claim form renders for a signed-in session only.
- Libraries: none.
- Tests: unit tests for `lib/lake/selection.ts`; integration test for
  `lib/queries/scrub.ts` with seeded `lake.objects` and citations. By hand:
  drag across a line break, across two columns, and from bottom to top;
  check the snapped quote; check that highlights stay on their words at 100%
  and 150% browser zoom and at a narrow window.

### 10c. Claim form, Verified and Dismiss for runs and names (L)

Depends on 10b.

- Touches: `components/ClaimForm.tsx` (client: statement kind, its fields,
  the target record by lookup or "create", source class radio on first use
  of a file); `lib/citations/kinds.ts` (new: a zod schema per kind for
  `says`, its mapping to table columns, and a diff of `says` against an
  existing row); `lib/db-ops/citations.ts` `verifyCitation` (one
  transaction: create or update the target row through `insertRun`,
  `insertWrestler`, or an update of `wrestlers.other_ring_names`; or, in
  "disagree" mode, leave the row and set `disagrees`; then set status,
  target, `verified_by`, `verified_at`); the research source row for the file
  on first verify (one `research_sources` row per lake object, see risk 12);
  `lib/actions/citations.ts` (`createClaimAction`, `verifyAction`,
  `dismissAction`, each starting with `requireSessionOrThrow()`);
  `app/api/lookup/route.ts` (GET `?kind=wrestler|territory|title&q=`, top 20
  by `ILIKE`, a read with no session check).
- Kinds in this item: `run` and `name`. Match and event wait for their
  tables (risk 10). Reign is 10d.
- When the row holds a different value, the form lists both values per
  field from the `kinds.ts` diff, with two buttons: update the row, or keep
  it and record the citation as disagreeing.
- Tests: unit tests for the `kinds.ts` diff. Integration: verify creates a
  run and links the citation; "update" changes the row; "disagree" leaves
  the row and sets `disagrees`; dismiss; each action refuses a missing
  session (mock `@/auth` as `api-gating.test.ts` does). By hand: one full
  pass on a magazine page from selection to the wrestler page.

### 10d. Reigns (M)

Depends on 10c.

- Touches: `lib/citations/kinds.ts` (kind `reign`); `verifyCitation` (reign
  branch); the lookup route (titles); `ClaimForm` (candidate reigns for the
  chosen title and wrestler, matched by start year, and "insert after reign
  N" for a new one).
- A new reign needs a `sequence_order`. The unique constraint on
  `(title_id, sequence_order)` is not deferrable, so shifting later reigns
  takes two updates in the transaction: negate the affected values, then
  write them back plus one. `reign_number`, `reign_number_for_wrestler` and
  `duration_days` on neighbouring rows are left as they are and listed in the
  form as stale (risk 11).
- Tests: integration: a reign inserted mid-lineage keeps orders unique and
  contiguous; a disagreeing start date is recorded with `disagrees` set.

### 11a. Provenance on record pages (M)

Depends on 10c; reigns after 10d.

- Touches: `lib/queries/citations.ts` (new `citationsForRows(db, table,
  ids)`: one query per table per page for the citations not dismissed, and a
  pure `isVerified(value, citations)` that applies architecture section 4: a
  verified citation agreeing with the value, or agreeing citations from one
  primary or two distinct secondary sources, disagreeing ones excluded);
  `components/Provenance.tsx` (new server component: an "unverified" mark
  when `isVerified` is false; each citation's quote, source and class, status,
  verifier and date, and a link to
  `/lake/scrub/<object-id>?page=<n>#c<citation-id>`);
  `app/wrestler/[id]/page.tsx` (the wrestler row, its runs, and a new title
  reigns section queried from `reigns` with its id, since
  `v_wrestler_title_history` has no reign id); `app/territory/[id]/page.tsx`
  (runs).
- The chain from citation to `lake.objects` (Silo key, hash, original URL,
  capture date) is the header built in 10b.
- Tests: unit tests for `isVerified`: one verified citation from a
  secondary source is verified; one unverified citation from a secondary
  source is not; two unverified from distinct secondary sources are; two
  from the same secondary source are not; one unverified from a primary
  source is; only disagreeing citations, verified or not, are not; dismissed
  and classless citations count for nothing. Integration test for
  `citationsForRows`. By hand: a wrestler with no citations shows every row
  unverified; after one verify, the run shows its quote and the link opens
  the page at the highlight.

### 12a. First sweeper, on magazine text (M)

Depends on 9a, 10a.

- Touches: migration `00NN_lake_sweeps.sql` (`lake.sweeps`: `derivative_id`,
  `sweeper`, `swept_at`, `claims_written`, primary key on the first two);
  `lake/steps/sweep-magazine.ts` (worker step: each `text-layer` derivative
  with no sweeps row for this sweeper); `lake/sweepers/prompts.ts` (one prompt
  per kind: `run`, `reign`); `lib/db-ops/citations.ts` `proposeCitation`
  (`findQuote`, then insert `unverified` with `proposed_by` and `says_key`,
  setting the target when the subject finds exactly one row, or discard);
  `mcp/api/index.ts` and `mcp/types/api.d.ts` (`citations.propose`, the same
  db-op, for 12b and for research sessions); `package.json`
  (`@anthropic-ai/sdk`); gwp_infra `pwr/docker-compose.yml` (an
  `ANTHROPIC_API_KEY` on `pwr-lake`, a change in that repository).
- One request per page, with structured output (`output_config.format`, a
  JSON schema of `{ claims: [{ kind, quote, says }] }`). The skill default
  model is `claude-opus-5-5`; the model and a monthly budget are Josh's call
  (risk 13). The Message Batches API halves the price for this kind of
  background job and can replace per-page calls once the prompt is settled.
- The sweeper writes `citations` rows and nothing else.
- Tests: unit tests turning a canned model response into proposals (quote
  found, quote absent, quote found twice). Integration: `proposeCitation`
  writes `unverified` rows and leaves the dataset tables' row counts
  unchanged; two `run` statements from one passage for two wrestlers write
  two citations, and the same statement proposed twice writes one; a second
  run of the step skips derivatives with a sweeps row.
  By hand: run on five pages and read the queue for wrong and missed claims.

### 12b. Ingest scripts as sweepers (L in total, S or M per script)

Depends on 12a and on the capture rule from item 3 ("an ingest script saves
its capture under `scrape/`"). One PR per script, starting with
`bibliography/ingest_wwa_world_title.py`.

- The script reads its capture from `pw-raw/scrape/<source>/<date>/`, and
  for each fact it writes today it calls MCP `citations.propose` with the
  quote and the statement. The capture's text layer is the web text layer
  from 9c. The reign rows these scripts already wrote stay; the proposals
  attach to them for Josh to verify.
- Unknown: neither WWA script kept its capture. Each needs the source page
  captured again before it can cite it.
- Tests: pytest with the MCP call stubbed; by hand, one run against a test
  stack.

### 9b. Transcripts for kept videos (S to M)

Depends on WBK-297 and WBK-300.

- Touches: `lake/steps/video-transcript.ts` (for kept videos still on
  YouTube: `POST https://www.youtube-transcript.io/api/transcripts` with up
  to 50 video ids per request, throttled to 5 requests per 10 seconds and
  honoring `Retry-After` on a 429; each response item is
  `{ id, tracks: [{ transcript: [{ text, ... }] }] }`, and the entries of
  `tracks[0].transcript` are mapped into
  `pw-curated/text/v1/<object-id>/transcript.json` with `text` and
  `cues: [[start, end, t_start_s, t_end_s], ...]`); `lake/transcripts/client.ts`
  (the service client, its key read from the worker's environment and never
  logged, as `YOUTUBE_TRANSCRIPT_IO_TOKEN`); gwp_infra `pwr/docker-compose.yml`
  (the variable on `pwr-lake`).
- Speech-to-text (Whisper or whisper.cpp) is left out until kept videos
  missing from YouTube need it.
- Tests: unit test of the mapping from a recorded service response fixture to
  `text` and `cues`, with offsets in code points; the client is stubbed.

### 10e. Transcript pane on the scrubbing page (M)

Depends on 9b, 10c, WBK-300.

- Touches: `app/lake/scrub/[objectId]/page.tsx` (a branch for video
  objects); `components/SelectableText.tsx` (inline mode: one span per cue);
  a client wrapper around the WBK-300 player that seeks on cue click and has
  "mark start" and "mark end" buttons for a time-range citation (`{ t_start_s,
  t_end_s }`, `quote` null).
- Tests: unit test for cue lookup by time. By hand: click a line and check
  the seek; mark a range and verify a claim.

### 9c and 10f. Captured web pages (S)

Depends on 10c.

- Touches: a worker step that registers the extracted Markdown already in
  `pw-raw/web/...` as a `text-layer` derivative (NFC, no other change); the
  scrubbing page branch that renders it in `SelectableText` inline mode with
  `white-space: pre-wrap`.
- Tests: by hand on two captured pages.

### Sizes

| Item | Design item | Size | Depends on |
|---|---|---|---|
| 9a Page images and text for magazines | 9 | M | WBK-297 |
| 10a Citations table and db-ops | 10 | S | WBK-297 |
| 10b Scrubbing list and page view | 10 | M | 9a, 10a, WBK-298 |
| 10c Claim form, runs and names | 10 | L | 10b |
| 10d Reigns | 10 | M | 10c |
| 11a Provenance on record pages | 11 | M | 10c, 10d |
| 12a First sweeper | 12 | M | 9a, 10a |
| 12b Ingest scripts as sweepers | 12 | L in total | 12a, 9c, item 3 |
| 9b Transcripts | 9 | S to M | WBK-297, WBK-300 |
| 10e Transcript pane | 10 | M | 9b, 10c, WBK-300 |
| 9c and 10f Web pages | 9, 10 | S | 10c |

## Risks and unknowns

1. **Selection over a page image.** Box units differ: `pdftotext` reports PDF
   points, Tesseract reports pixels at the render resolution. Both are
   converted to image pixels at write time, and the overlay is positioned in
   percent so it scales with the image. A drag across a two-column page
   selects spans in document order, which can take in words from the other
   column between the two ends. The snapped quote appears in the form before
   saving, so a wrong range is visible; the 10b hand check covers it.
2. **How many PDFs carry a text layer is unknown.** Archive.org originals
   vary. Before sizing 9a, run `pdffonts` and `pdftotext` over a sample
   of about 20 PDFs. Tesseract on newsprint halftones and display type gives
   low accuracy, and at a few seconds a page, OCR of tens of thousands of pages is
   days of CPU on Frontera. Archive.org items also publish their own OCR with
   word boxes (`_hocr.html`); using it is a possible shortcut, left out of
   this plan.
3. **Text layer stability.** `datalake.md` says the cleaned stage is rebuilt
   from raw when a step changes. A rebuilt text layer with different text
   breaks every offset made against it. Versioned keys and new derivative
   rows on rerun keep old citations valid; a citation is never moved to a new
   layer without Josh verifying it again.
4. **Offset units.** JavaScript indexes strings in UTF-16 code units, Python
   in code points, so the two disagree on any character outside the Basic
   Multilingual Plane and on text normalized in other forms. All offset
   arithmetic stays in TypeScript, and Python goes through
   `citations.propose`.
5. **Migration numbering.** The next free number on `main` is `0011`, but
   WBK-297 and WBK-300 add migrations first. Each migration's number and
   `when` are chosen at PR time, after checking `.claude/worktrees/*` and
   open branches. Two old branches,
   `claude/wrestling-territories-db-7d551a` and
   `claude/substack-wrestler-researcher-62dcfd`, hold stale copies of
   `0008` and `0010`. `pnpm db:generate` stays off-limits, so both
   migrations are written by hand.
6. **The polymorphic target has no foreign key.** Deleting a dataset row
   leaves its citations pointing at nothing, and `mergeWrestlers` must
   repoint citations (10a). Runs and reigns keep their ids through a wrestler
   merge, so their citations survive it. `citationsForRows` treats a
   citation with no row as absent.
7. **Auth.** The middleware attaches a session and blocks nothing, so each
   new action and mutating route checks the session itself.
   `session.user.id` is undefined under the current JWT setup, so `verified_by`
   needs the `session` callback in 10a. In this Next.js version the
   `middleware` file name is deprecated in favor of `proxy`; scrubbing needs
   no change to it. The scrubbing page is readable by anyone who reaches
   `pwr.xmag.us`, which puts magazine page scans in front of every pwr viewer,
   matching decision 6 of `datalake.md`.
8. **Silo from the browser.** Signed URLs need the browser to reach
   `https://s3.frontera.xmag.us`; a proxy route through the app avoids that.
   WBK-298 decides, and 10b follows.
9. **OCR in an image.** Tesseract and its English data go into the image that
   runs `pwr-lake`. If that is the `tools` target, `pwr-mcp` and
   `pwr-migrate` grow by the same amount and change in no other way. A
   separate `lake` target built from `tools` keeps them as they are, at the
   cost of a third target. WBK-297's choice for `ffprobe` and `pdfinfo`
   settles it.
10. **Kinds with no table.** Matches and events have no tables, so the form
    offers `run`, `name` and `reign`. A claim of another kind can be kept as
    an unverified citation with no target until the table exists.
11. **Reign insertion.** Inserting into a lineage shifts `sequence_order` on
    later rows (two updates, as above). Derived columns on neighbouring
    reigns go stale and are left for Josh to correct.
12. **Research source per file.** `research_sources.url` is NOT NULL and
    unique, and a lake object may have no URL. One `research_sources` row per
    lake object, with the original URL or `silo://pw-raw/<key>`, satisfies
    the constraint. Existing rows keep a null `class`, meaning unknown.
13. **Sweeper cost.** One magazine page is on the order of 2,000 input
    tokens. Tens of thousands of pages at `claude-opus-5-5` input prices
    come to hundreds of dollars per full pass before output tokens, half that
    through Message Batches. Sweeping issue by issue, starting with the
    issues Josh is reading, keeps the spend in step with review.
14. **No DOM tests.** The unit project runs in `node`. Selection and
    highlight logic is kept in pure functions so it can be unit-tested; drag
    behavior is checked by hand. Adding jsdom and Testing Library is not
    planned.
15. **Next.js docs version.** The readable docs, in the main checkout's
    `node_modules`, are from Next.js 16.2.4, while `package.json` pins
    16.5.0. Route handler and server action details are checked against an
    install of the pinned version before 10b and 10c are written.
16. **Transcript quality.** The service's text for 1970s and 1980s footage
    (crowd noise, interview audio) may be poor, and a kept video taken down
    from YouTube gets none. Their share decides whether speech-to-text is
    needed.
17. **Transcript response shape.** The service's n8n example shows the
    response as `{ id, tracks: [{ transcript: [{ text }] }] }` per video. It
    leaves out the time fields on each entry and their units, what the other
    tracks are (languages, or captions against auto-captions), and what a
    video with no captions returns. One call on a known video, saved as the
    test fixture, settles them before 9b is written. If the entries carry no
    times, click-to-seek in story 10 has nothing to seek by.
