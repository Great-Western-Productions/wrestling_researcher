# Scrubbing: technical design

Kaneo WBK-374. Covers items 9 to 12 of the order of work in
`docs/design/datalake.md`: text layers, the `citations` table and
`research_sources.class`, the scrubbing page, provenance on record pages, and
the first sweeper. It assumes items 2 to 8 as that document describes them:
buckets `pw-raw` and `pw-curated`, schema `lake` with `lake.objects`,
`lake.reviews`, `lake.derivatives` and `lake.promotions`, the `pwr-lake`
worker, Render, and the `videos` table.

Nothing here is built.

## Changes to the approved design

| Approved design | This design | Reason |
|---|---|---|
| `citations.disagrees` boolean | Dropped. A citation disagrees on a field when its stated value differs from the row's current value, computed when the page is read | Rows are also edited through the existing forms and the MCP server, so a stored flag goes stale on the first such edit |
| No record of overwritten values | `citations.replaced jsonb`: the row values a Verify overwrote | The dataset has no corrections log, and "update the row" otherwise destroys the old value |
| `locator` `{ page, start, end }` | Same shape, with `start` and `end` defined as Unicode code points into one page's text, end exclusive | Josh's browser and the sweeper must count the same characters |
| Statement kinds reign, run, match, name, event | reign, run, name, wrestler | `match` and `event` have no tables; section 4 of the datalake design holds them until those entities exist |
| No job table for sweepers | `lake.sweeps`, one row per text layer per sweeper version | Records what was swept, with which prompt and at what cost, and is the claim that stops a text layer being swept twice |

## 1. Schema

### `research_sources.class`

```sql
ALTER TABLE "research_sources"
  ADD COLUMN "class" text
  CONSTRAINT "research_sources_class_check" CHECK ("class" IN ('primary', 'secondary'));
```

Nullable. The 35 existing rows start unclassified, and a source with no class
counts toward no record's verification until Josh sets it. The Verify form
asks for the class when the citation's source has none.

A cited lake object gets one `research_sources` row, found or created by URL
(the column is unique): the object's `source_url` when it has one (the YouTube
watch URL, the captured page, the archive.org item), otherwise
`s3://<bucket>/<key>`. Two downloads of one video share a row. For a magazine
PDF linked to `periodical_issues`, `description` is filled from the periodical
title and issue date. An ingest capture under `scrape/` cites a different
source per line (the page each line came from), which is why `citations`
carries `source_id` as well as `object_id`.

### `citations`

In schema `public`, beside `research_sources`, because it is dataset
provenance. It references the `lake` schema, so its migration comes after
item 5's.

| Column | Type | Null | Meaning |
|---|---|---|---|
| `id` | integer identity | no | |
| `source_id` | integer, FK `research_sources(id)` ON DELETE RESTRICT | no | the source the statement comes from; holds `class` |
| `object_id` | integer, FK `lake.objects(id)` ON DELETE RESTRICT | no | the file read |
| `derivative_id` | integer, FK `lake.derivatives(id)` ON DELETE RESTRICT | yes | the text layer the range points into; null for a time range on video |
| `locator` | jsonb | no | `{ page, start, end }` for a PDF, `{ start, end }` for a transcript or web page, `{ t_start_s, t_end_s }` for something seen on video |
| `quote` | text | yes | the highlighted text, copied from the text layer at the range; null when `derivative_id` is null |
| `says` | jsonb | no | the statement (section 3) |
| `says_key` | text | no | the statement's identity: its kind and subject, normalized (section 3) |
| `status` | text | no | `unverified`, `verified` or `dismissed`; default `unverified` |
| `proposed_by` | text | yes | sweeper name and version, `reign@v1`; null when Josh made the highlight |
| `target_table` | text | yes | `wrestlers`, `reigns` or `wrestler_territory_runs` |
| `target_id` | integer | yes | the row in `target_table` |
| `replaced` | jsonb | yes | `{ column: old value }` for each value this Verify overwrote |
| `verified_by` | text, FK `auth_user(id)` ON DELETE SET NULL | yes | |
| `verified_at` | timestamptz | yes | |
| `created_at` | timestamptz | no | default `now()` |

`target_table` and `target_id` form a reference to three tables with no
foreign key. Two places keep it true: `mergeWrestlers` in
`lib/db-ops/wrestlers.ts` repoints `citations` rows with
`target_table = 'wrestlers'` from the duplicate to the survivor, as it already
does for `ranking_entries`; and the record page shows a citation whose target
row is gone as orphaned. Per-table foreign key columns were the alternative;
they need a column and a merge change per table either way, and the list of
targets grows each time an entity table (matches, events) is added.

The RESTRICT on `object_id` and `derivative_id` keeps a cited file and its
text layer from being deleted, so a highlight can always be re-rendered. A
deletion list from the `/lake` review excludes objects with citations.

### `lake.sweeps`

```
lake.sweeps
  id, derivative_id, sweeper        -- 'reign@v1'
  status                            -- running | done | failed
  attempts, model, calls, input_tokens, output_tokens, cost_usd,
  proposed, discarded, error, started_at, finished_at
  unique (derivative_id, sweeper)
```

Section 5 covers its use.

### Migration sketch

One hand-written migration, numbered after items 5 and 8, with its
`meta/_journal.json` entry and a `when` later than the newest applied
migration. Check `.claude/worktrees/*` and open branches for unmerged
migration files before picking the number. Applied by `pwr-migrate` at deploy.

```sql
ALTER TABLE "research_sources" ADD COLUMN "class" text;--> statement-breakpoint
ALTER TABLE "research_sources" ADD CONSTRAINT "research_sources_class_check"
  CHECK ("class" IN ('primary', 'secondary'));--> statement-breakpoint

CREATE TABLE "citations" (
  "id" integer PRIMARY KEY GENERATED BY DEFAULT AS IDENTITY,
  "source_id" integer NOT NULL,
  "object_id" integer NOT NULL,
  "derivative_id" integer,
  "locator" jsonb NOT NULL,
  "quote" text,
  "says" jsonb NOT NULL,
  "says_key" text NOT NULL,
  "status" text DEFAULT 'unverified' NOT NULL,
  "proposed_by" text,
  "target_table" text,
  "target_id" integer,
  "replaced" jsonb,
  "verified_by" text,
  "verified_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "citations_status_check"
    CHECK ("status" IN ('unverified', 'verified', 'dismissed')),
  CONSTRAINT "citations_target_table_check"
    CHECK ("target_table" IN ('wrestlers', 'reigns', 'wrestler_territory_runs')),
  CONSTRAINT "citations_target_pair_check"
    CHECK (("target_table" IS NULL) = ("target_id" IS NULL)),
  CONSTRAINT "citations_verified_check"
    CHECK ("status" <> 'verified'
           OR ("target_id" IS NOT NULL AND "verified_at" IS NOT NULL)),
  CONSTRAINT "citations_quote_check"
    CHECK (("derivative_id" IS NULL) = ("quote" IS NULL)),
  CONSTRAINT "citations_says_kind_check"
    CHECK ("says" ? 'kind')
);--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_source_fk"
  FOREIGN KEY ("source_id") REFERENCES "public"."research_sources"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_object_fk"
  FOREIGN KEY ("object_id") REFERENCES "lake"."objects"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_derivative_fk"
  FOREIGN KEY ("derivative_id") REFERENCES "lake"."derivatives"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "citations" ADD CONSTRAINT "citations_verified_by_fk"
  FOREIGN KEY ("verified_by") REFERENCES "public"."auth_user"("id") ON DELETE SET NULL;--> statement-breakpoint

-- record pages: verified and unverified citations for a set of rows
CREATE INDEX "idx_citations_target" ON "citations" ("target_table", "target_id")
  WHERE "status" <> 'dismissed';--> statement-breakpoint
-- scrubbing page and queue: claims on one file
CREATE INDEX "idx_citations_object" ON "citations" ("object_id", "status");--> statement-breakpoint
CREATE INDEX "idx_citations_source" ON "citations" ("source_id");--> statement-breakpoint
-- a sweeper proposes one statement once per range; one passage can hold
-- several statements of a kind (two wrestlers placed in one territory)
CREATE UNIQUE INDEX "citations_proposal_key"
  ON "citations" ("derivative_id", "locator", "says_key")
  WHERE "proposed_by" IS NOT NULL;--> statement-breakpoint

CREATE TABLE "lake"."sweeps" (
  "id" integer PRIMARY KEY GENERATED BY DEFAULT AS IDENTITY,
  "derivative_id" integer NOT NULL,
  "sweeper" text NOT NULL,
  "status" text DEFAULT 'running' NOT NULL,
  "attempts" integer DEFAULT 1 NOT NULL,
  "model" text,
  "calls" integer DEFAULT 0 NOT NULL,
  "input_tokens" integer DEFAULT 0 NOT NULL,
  "output_tokens" integer DEFAULT 0 NOT NULL,
  "cost_usd" numeric(10, 4) DEFAULT 0 NOT NULL,
  "proposed" integer DEFAULT 0 NOT NULL,
  "discarded" integer DEFAULT 0 NOT NULL,
  "error" text,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  CONSTRAINT "sweeps_status_check" CHECK ("status" IN ('running', 'done', 'failed')),
  CONSTRAINT "sweeps_derivative_sweeper_key" UNIQUE ("derivative_id", "sweeper")
);--> statement-breakpoint
ALTER TABLE "lake"."sweeps" ADD CONSTRAINT "sweeps_derivative_fk"
  FOREIGN KEY ("derivative_id") REFERENCES "lake"."derivatives"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE INDEX "idx_sweeps_finished" ON "lake"."sweeps" ("finished_at");
```

The id types follow the repository's convention, integer identity. If item 5
gives `lake.objects` or `lake.derivatives` a different id type, the foreign
key columns take that type.

`tables.ts` gains `class` on `research_sources`, the `citations` table, and
`sweeps` on the `lake` `pgSchema` that item 5 declares; `relations.ts` gains
`citations` to `research_sources`, `lake.objects`, `lake.derivatives` and
`auth_user`. Declaring them keeps `drizzle-kit` from reading them as tables
to drop.

## 2. Text layers and highlight anchoring

Each text layer is one `lake.derivatives` row. A text layer is immutable: a
re-run writes new files under a new key and a new row, and the old row stays
while citations reference it, so a highlight always re-renders against the
characters it was made on. The scrubbing page opens the newest layer; a
citation on an older layer opens that layer.

Offsets are Unicode code points into the text after NFC normalization, start
inclusive, end exclusive. The browser converts its UTF-16 positions with
`Array.from(text)`. On every write of a citation (Josh's or a sweeper's), the
server reads the text layer from Silo, checks the range, and sets `quote` to
the characters at that range. A quote typed or sent by a client is discarded.

### Magazine PDFs

Engine: Tesseract 5 (Debian package `tesseract-ocr`, English, LSTM engine,
automatic page segmentation), run in the `pwr-lake` worker next to the
`pdfinfo` the indexer already runs. It needs no GPU and no new service. The
text already embedded in some archive.org PDFs is ignored, so every magazine
page goes through one engine and one format.

Per PDF page, the worker:

1. Rasterizes the page at 300 dpi grayscale with `pdftoppm` for OCR, and at
   150 dpi as JPEG for display.
2. Runs `tesseract page.png - tsv`, which gives one row per word with its box,
   block, paragraph and line numbers, in reading order.
3. Builds the page text from those rows: a space between words on a line,
   `\n` between lines, `\n\n` between paragraphs and blocks. Line-end
   hyphens stay as printed.
4. Writes the page JSON and the display JPEG.

Files, under one prefix per run, recorded as one derivative row with
`purpose = 'ocr'` and `key` = the prefix:

```
pw-curated/text/<object-id>/ocr-<YYYYMMDDTHHMMSS>/0001.json
pw-curated/text/<object-id>/ocr-<YYYYMMDDTHHMMSS>/0001.jpg
```

Page JSON, word boxes in pixels of the 300 dpi raster:

```json
{
  "page": 1,
  "width": 2550,
  "height": 3300,
  "text": "DICK THE BRUISER\nREGAINS WWA CROWN\n\nIndianapolis, Ind. ...",
  "words": [[0, 4, 212, 180, 398, 246], [5, 8, 410, 180, 520, 246]]
}
```

Each `words` entry is `[start, end, x0, y0, x1, y1]`: the word's offsets into
`text` and its box. The text and the boxes are one file from one run, so they
cannot drift apart. hOCR was the alternative; it would have the browser and
the worker each rebuild the text from HTML, in two languages, with two chances
for the character counts to disagree.

Selection over the page image: the page renders the JPEG and, over it, one
transparent `<span>` per word in `text` order, positioned by percentages
(`x0 / width`, `y0 / height`), so the overlay scales with the image. Native
text selection across the spans gives the first and last word; the selection
snaps to whole words, and shift-click on a word extends it. Since the spans
are in Tesseract's reading order, a drag down one column of a multi-column
page selects in reading order. A citation renders by giving every word whose
range overlaps `[start, end)` a background.

`locator.page` is the PDF page index, starting at 1. Printed page numbers are
not recorded.

Volume: 785 PDFs at a few dozen pages each is tens of thousands of pages. The
worker runs one OCR job at a time at low CPU priority, and the scrubbing page
works for a PDF as soon as its layer exists, so pages can be scrubbed while
the backlog runs. Order: PDFs linked to `periodical_issues` first, by
periodical.

### Video transcripts

Engine: youtube-transcript.io, which Josh already subscribes to. The
`pwr-lake` worker calls `POST https://www.youtube-transcript.io/api/transcripts`
with `Authorization: Basic <token>` and a body of `{ "ids": [...] }`, up to 50
YouTube video ids per request, at most 5 requests per 10 seconds (a 429 carries
`Retry-After`). The token is `YOUTUBE_TRANSCRIPT_IO_TOKEN` in the worker's
environment. Each video not fetched before uses one transcript from the plan.
The response is one item per video, `{ id, tracks: [{ transcript: [{ text,
... }] }] }`, the shape the service's own n8n example reads (it joins
`tracks[0].transcript[].text`). The time fields on each `transcript` entry
are not in that example. The worker writes the entries into the shape below,
so nothing downstream depends on the service. A kept video no longer
on YouTube gets no transcript until a speech-to-text step is needed. One file
per video, `purpose = 'transcript'`:

```
pw-curated/text/<object-id>/transcript-<YYYYMMDDTHHMMSS>.json
```

```json
{
  "text": "Welcome back to Championship Wrestling ...",
  "segments": [[0, 41, 0.0, 3.2], [42, 97, 3.2, 7.9]]
}
```

Each segment is `[start, end, t_start_s, t_end_s]`. A highlight is
`{ start, end }` into `text`; clicking a line seeks the player to the
`t_start_s` of the segment holding its start. Something seen and not said is
a `{ t_start_s, t_end_s }` locator with no derivative and no quote, marked
with in and out points on the player. Scrubbing starts with magazines, so the
transcript job and the video side of the page come after the magazine side
works.

### Captured web pages

The extracted Markdown in `pw-raw/web/<host>/<date>/` is the text layer. Its
derivative row has `purpose = 'web-text'` and points at the `pw-raw` key, so
nothing is copied. The page shows the Markdown as preformatted text, so
offsets map one to one, with a link to the captured HTML.

## 3. Statements and Verify

`says` holds one statement. Its keys that share a name with a column of the
target table are values for that column, in that column's format; this is
what lets the record page compare a citation to the row (section 4). Names of
related records (`title`, `champions`, `wrestler`, `territory`) are as the
source prints them until Verify, which adds the resolved ids.

Dates use the format `reigns` already uses: `1975-03-14`, `1975-03` or
`1975`, with a `_precision` of `day`, `month` or `year`. `as_of` is a date
on which the source places the fact (a magazine saying "the current
champion"), and agrees with a row when it falls between the row's start and
end.

### Statement identity

`says_key` is computed by `statementKey(says)` in `lib/citations/says.ts`
when a citation is written, by a sweeper or by Josh's highlight. It joins the
kind and the subject fields, each trimmed, case-folded and with runs of
whitespace collapsed:

| Kind | Subject fields | Example |
|---|---|---|
| `reign` | `title`, `champions` sorted, `start_date` (or `as_of`) | `reign\|wwa world heavyweight championship\|dick the bruiser\|1975-03-14` |
| `run` | `wrestler`, `territory` | `run\|dick murdoch\|championship wrestling from florida` |
| `name` | `wrestler`, `ring_name` | `name\|dick the bruiser\|the bruiser` |
| `wrestler` | `wrestler` | `wrestler\|dick the bruiser` |

The key holds the subject only, so a retried sweep that words the other
fields differently still collides with the first proposal, while two
statements of one kind in one passage (two wrestlers placed in a territory)
get two keys and two citations.

### `reign` targets `reigns`

```json
{
  "kind": "reign",
  "title": "WWA World Heavyweight Championship",
  "champions": ["Dick the Bruiser"],
  "team_name": null,
  "start_date": "1975-03-14",
  "start_date_precision": "day",
  "end_date": null,
  "end_date_precision": null,
  "won_in_city": "Indianapolis",
  "won_in_state": "IN",
  "won_in_country": "US",
  "as_of": null,
  "title_id": 2,
  "wrestler_ids": [41]
}
```

`title_id` and `wrestler_ids` are added at Verify. Josh picks the reign from
the title's lineage around the date, or creates one. A new reign takes the
`sequence_order` its start date (or `as_of`) gives it among the title's
reigns, and the later reigns move up by one in the same transaction: first to
negative values, then to their new places, since
`reigns_title_id_sequence_order_key` is checked row by row. One champion sets
`reigns.wrestler_id`; two or more leave it null and write
`reign_participants`, the shape `migrate_titles_tag_support.py` set. A title
missing from `titles` (two exist today) is created from the form with its name
and territory.

### `run` targets `wrestler_territory_runs`

```json
{
  "kind": "run",
  "wrestler": "Dick Murdoch",
  "territory": "Championship Wrestling from Florida",
  "start_year": 1975,
  "start_month": 3,
  "end_year": null,
  "end_month": null,
  "ring_name_during_run": null,
  "role_during_run": null,
  "as_of": "1975-03",
  "wrestler_id": 88,
  "territory_id": 14
}
```

Josh picks an existing run of that wrestler in that territory or creates one
with the existing `insertRun` in `lib/db-ops/runs.ts`.

### `name` targets `wrestlers`

```json
{ "kind": "name", "wrestler": "Dick the Bruiser", "ring_name": "The Bruiser", "wrestler_id": 41 }
```

Agrees when `ring_name` matches `primary_ring_name` or one entry of
`other_ring_names` (split on commas and semicolons, case ignored). Otherwise
Verify appends it to `other_ring_names`. A new ring name adds to the row and
conflicts with nothing.

### `wrestler` targets `wrestlers`

```json
{
  "kind": "wrestler",
  "wrestler": "Dick the Bruiser",
  "legal_name": "William Fritz Afflis",
  "hometown_billed": "Delphi, Indiana",
  "weight_lbs": 260,
  "wrestler_id": 41
}
```

Allowed keys: `legal_name`, `born_date`, `died_date`, `hometown_billed`,
`hometown_real`, `height_inches`, `weight_lbs`, `finisher`, `debut_year`,
`retired_year`. One citation may state several.

### Finding or creating the record

The form searches `wrestlers` and `pending_wrestlers` by name. Picking a
pending wrestler promotes it through the existing pending flow; a name found
nowhere creates a `wrestlers` row with `primary_ring_name` set. Territories and
titles are searched and created the same way.

### Verify

Server actions in `pwr-web/lib/actions/citations.ts`, each starting with
`requireSessionOrThrow()`:

- `verifyCitation({ citationId } | { highlight }, { says, target, sourceClass, onConflict })`
  verifies an agent's proposal, or creates and verifies Josh's own highlight
  in one step.
- `dismissCitation(citationId)` sets `dismissed`. The row stays, so a re-sweep
  does not propose the same range again.

One transaction:

1. Lock the citation (`FOR UPDATE`) and require `unverified`, or insert the
   new highlight. When Josh changes the range of a proposal, the proposal is
   dismissed and a new citation with his range is verified, keeping
   `proposed_by`.
2. Read the text layer, check the range, set `quote` from it.
3. Set `research_sources.class` when it is null; the form requires it.
4. Resolve or create the target row as above, and add the resolved ids to
   `says`.
5. Compare each column key of `says` with the row. Blank columns are filled.
   For columns that hold a different value, `onConflict` decides: `update`
   writes the citation's value and records the old one in `replaced`; `keep`
   leaves the row alone and the citation stands as the dissenting version.
6. Set `status = 'verified'`, `target_table`, `target_id`, `verified_by` (the
   session user), `verified_at = now()`.

The kind-to-table mapping is one object in `pwr-web/lib/db-ops/citations.ts`:
for each kind, its table, its allowed column keys, a zod schema for `says`,
and its find and create functions (reusing `insertRun` and the wrestler
inserts in `lib/db-ops/wrestlers.ts`).

## 4. Disagreement

A verified citation disagrees with its row on a column when `says` holds that
column and the value differs from the row's current value (strings compared
trimmed and case-folded, dates compared with their precision). Nothing is
stored for it; the record page and the scrubbing page compute it from the
citation and the row. When Josh later updates the row to another value, the
citations behind the old value show as disagreeing from then on, and the
value they stated stays in their `says`. Both versions are kept, each with its
source, as the `pwr-research` standard requires.

A value is verified when either holds:

1. Josh verified a citation that agrees with it.
2. The citations agreeing with it, verified or unverified, come from one
   source with `class = 'primary'`, or from two distinct sources with
   `class = 'secondary'`. Two citations from one source count once.

Dismissed citations and disagreeing citations count toward neither. A source
with no class counts toward neither threshold. The second rule only labels a
value already in the row; a dataset row still changes only at Verify.

On a record page each value shows its agreeing citations, and below it any
other version: "Other version: 21 Mar 1975, *Wrestling Revue* June 1975,
p. 12 (secondary)", linking to the citation. On the scrubbing page a verified
citation that disagrees with its row takes a third highlight color, next to
unverified and verified.

## 5. Sweepers

### Where and when

In the `pwr-lake` worker, the same service as the indexer and the OCR job. A
loop every five minutes looks for text layers of kept objects with no sweep
by the current version of a sweeper:

```sql
SELECT d.id
FROM lake.derivatives d
JOIN lake.objects o ON o.id = d.object_id
WHERE d.purpose IN ('ocr', 'transcript', 'web-text')
  AND o.stage <> 'dropped' AND o.duplicate_of IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM lake.sweeps s
    WHERE s.derivative_id = d.id AND s.sweeper = $1)   -- 'reign@v1'
ORDER BY d.id
LIMIT 20;
```

A new text layer is swept on the next pass. Bumping a sweeper's version
(`reign@v2`) makes it sweep every layer again; that is a decision Josh makes,
because of the cost.

### Claim and job record

The worker claims a layer with
`INSERT INTO lake.sweeps (derivative_id, sweeper, model) VALUES (...) ON CONFLICT DO NOTHING RETURNING id`.
No row returned means another pass has it. On finish it sets `status`, the
token and cost totals, `proposed`, `discarded` and `finished_at`. A failure
sets `failed` and `error`; the loop retries failed rows with
`attempts < 3`, and resets `running` rows older than an hour, left by a
worker that died. Render's `FOR UPDATE SKIP LOCKED` queue is unnecessary
here: the unique key is the lock, and one worker replica runs.

### A sweeper's pass over a layer

A sweeper is one prompt for one statement kind. For a magazine it runs per
page:

1. A keyword filter on the page text decides whether the page is sent (for
   `reign`: champion, title, belt, crown). Pages without a match cost
   nothing.
2. The model gets the prompt for the kind and the page text, and returns JSON:
   an array of `{ quote, says }`, with a response schema, temperature 0 and a
   `max_tokens` cap.
3. Each item is checked: `says.kind` is the sweeper's kind and `says` is an
   object. Full validation of the fields happens at Verify, in the form.
4. The quote is located in the page text. Whitespace runs in the quote match
   any whitespace run in the text, and a line-end hyphen in the text matches
   nothing between two letters, so "champion" finds `cham-\npion`. No match
   means the item is discarded and counted. More than one match takes the
   first. The stored range is the match, and the stored `quote` is the text at
   that range, so every proposed highlight points at words on the page.
5. Insert:

```sql
INSERT INTO citations (source_id, object_id, derivative_id, locator, quote, says, says_key, proposed_by)
SELECT $source, $object, $derivative, $locator, $quote, $says, $says_key, 'reign@v1'
WHERE NOT EXISTS (
  SELECT 1 FROM citations c
  WHERE c.derivative_id = $derivative AND c.locator = $locator
    AND c.says_key = $says_key)
ON CONFLICT DO NOTHING;
```

The `NOT EXISTS` skips a range Josh already highlighted for that statement; the
partial unique index `citations_proposal_key` makes a repeated sweep a no-op,
including over proposals Josh dismissed. A sweeper writes `citations` and
`lake.sweeps` and no other table; its database role is granted `INSERT` on
`citations`, `SELECT, INSERT` on `research_sources`, and nothing on the
dataset tables.

The source row comes from the find-or-create in section 1. A sweeper creates
it with `class` null.

### Cost limits

- The keyword filter, per kind, before any call.
- `max_tokens` per call, and one call per page per kind.
- `SWEEP_DAILY_USD`: the loop sums `lake.sweeps.cost_usd` for the last 24
  hours and claims nothing new above it. Cost per call comes from
  OpenRouter's usage accounting in the response.
- A dedicated OpenRouter key for the worker with a credit limit set on the
  key, the hard stop if the daily check fails.
- Before sweeping the PDF backlog, a dry run counts the pages that pass the
  filter and multiplies by the mean cost of the first 50 pages swept. The
  backlog sweep runs after Josh signs off on that figure, as a bulk import
  does under the `pwr-research` skill.

### Ingest scripts as sweepers

An ingest script's capture under `pw-raw/scrape/` gets a derivative row with
`purpose = 'capture-text'` pointing at the capture. The script, in place of
writing dataset rows, inserts `unverified` citations with `proposed_by` set
to its name and version (`ingest_wwa_world_title@v1`), the quote being the
line or cell of the capture it parsed and `source_id` the page that line
came from. No model call, so `cost_usd` is 0. This comes after the first LLM
sweeper.

## 6. Provenance on record pages

The wrestler page (`app/wrestler/[id]`) and the territory page
(`app/territory/[id]`) load, alongside the rows they show today, one query
for the verified and unverified citations on all of them:

```sql
SELECT c.id, c.target_table, c.target_id, c.status, c.says, c.quote, c.locator,
       c.object_id, c.verified_at, u.name AS verified_by_name,
       s.id AS source_id, s.description, s.url, s."class",
       o.bucket, o.key, o.sha256, o.source_url, o.captured_at
FROM citations c
JOIN research_sources s ON s.id = c.source_id
JOIN lake.objects o ON o.id = c.object_id
LEFT JOIN auth_user u ON u.id = c.verified_by
WHERE c.status <> 'dismissed'
  AND ((c.target_table = 'wrestlers' AND c.target_id = $wrestler_id)
    OR (c.target_table = 'wrestler_territory_runs' AND c.target_id = ANY($run_ids))
    OR (c.target_table = 'reigns' AND c.target_id = ANY($reign_ids)));
```

`idx_citations_target` serves it. The page groups the rows by target and
column in TypeScript (`lib/queries/citations.ts`) and computes, per value,
the agreeing citations, the other versions and verified or unverified
(section 4). An unverified citation counts only when its target is set. A
sweeper sets the target at proposal time when the statement's subject finds
exactly one existing row by the search in section 3 (a run by wrestler and
territory, a reign by title and start date, a name or wrestler by wrestler);
an ingest-script sweeper sets the row it wrote. Otherwise the target waits
for Verify. A row meeting neither rule shows as unverified, which is every
row today.

Each citation shows the quote, the source and its class, who verified it and
when, and links to `/lake/scrub/<object-id>?c=<citation-id>`, which opens the
page and scrolls to the highlight. That page shows the `lake.objects` row:
the Silo bucket and key, the SHA-256, the original URL and the capture date,
with a short-lived Silo link to the raw file.

Reigns have no record page today, and the wrestler page does not list them.
Section 7 asks where they go.

The scrubbing queue at `/lake/scrub` is one grouped query over
`idx_citations_object`: per object, the unverified, verified and dismissed
counts, with the source description and class, sorted by unverified count.

## 7. Decisions for Josh

1. Drop `disagrees` and compute disagreement from the row, and add
   `replaced` to keep overwritten values. Both change the approved table.
2. First statement kinds: reign, run, name, wrestler. Match and event wait
   for their tables. The first sweeper: reign.
3. Where reign provenance shows: a title history section on the wrestler
   page, or a title page.
4. Default class for magazine sources: `secondary` set when the source row is
   created, or left blank for Josh to set per issue. Videos stay blank until
   judged per video.
5. OCR: Tesseract on every page, ignoring text already embedded in
   archive.org PDFs. Order: PDFs linked to `periodical_issues` first; which
   periodical first.
6. Transcripts: whether they wait until the magazine side works.
7. Sweeper model and money: the model (`covers/describe_covers.py` uses
   Claude Haiku 4.5), the daily budget, the credit limit on the worker's
   OpenRouter key, and sign-off before the backlog sweep.
