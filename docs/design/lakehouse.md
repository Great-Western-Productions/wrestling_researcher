# Lakehouse design: sources, claims, facts

Status: draft for Josh's approval (Kaneo WBK-373). Nothing here is built.

This design extends `docs/design/datalake.md` (WBK-291). That document moves
files: raw captures into `pw-raw`, a catalog in schema `lake`, review, and a
promotion step into the dataset. This one adds the layers above the files:

1. a registry of sources and the feeds that collect from them, kept as data;
2. extraction of what each capture says into claims, each tied to a place in
   the capture;
3. facts that cross-reference claims from several sources, with
   disagreements kept;
4. the dataset model those facts fill: promotions and territories,
   championship lineages, people in every role with dated runs, and events,
   cards and matches;
5. a reporting layer built from the facts.

The decisions of 2026-11-29 in `datalake.md` stand: Frontera's database takes
every write, the buckets are `pw-raw` and `pw-curated`, originals are kept,
drops are deleted from raw after Josh approves the list, a match video can be a
primary source, and the Friday Night Fury files stay out of the lake.

## What exists on 2026-12-07

| Piece | What it is | Where |
|---|---|---|
| Silo | MinIO fork, the S3 store | Frontera; `http://silo:9000` on the box, `https://s3.frontera.xmag.us` on the LAN, `https://s3.xmag.us` through the tunnel |
| `pw-datalake` bucket | videos, match cuts, magazine PDFs with `issue.json`, Crawl4AI pages under `web/` | Silo |
| MeTube | the yt-dlp front end; `upload.sh` copies each download and its `info.json` to Silo, then calls the WF-CG9 webhook | Frontera, `http://metube:8081` |
| Crawl4AI | the web scraper; jobs at `POST /crawl/job`, results pushed to a webhook | Frontera, `http://crawl4ai:11235`; its config file is outside git |
| Render | the ffmpeg job queue (probes, transcodes, extracts) on a Postgres jobs table | Frontera, `http://render:8000` |
| n8n | nine workflows in the "Pro Wrestling" folder | n8n Cloud, reaching Frontera through Access-protected tunnel names |
| Pro Wrestling Match Index | Google Sheet: `seeds` (58 YouTube search seeds), `index` (4,682 candidate videos), `matches` (761 matches an LLM read from transcripts), `crawls`, plus Fury production tabs | Google Drive |
| Periodical Catalog | Google Sheet fed each week from the archive.org `wrestlingmagazinesmisc` RSS | Google Drive |
| Researcher database | `pwr-db`, Postgres 17; 403 territories, 348 wrestlers, 920 pending names, 2 titles with 131 reigns, 1,606 periodical issues, 35 research sources | Frontera |

The sheet is the pipeline's control surface today, and its `active` column
carries two meanings. WF-CG9 downloads a video when `active` is TRUE and reads
FALSE as rejected. WF-CG8 sets `active` to FALSE once it has read a video's
matches. A video whose matches were read is never downloaded.

## The layers

| Layer | AWS counterpart | Here |
|---|---|---|
| Object store | S3 | Silo buckets `pw-raw` (as captured) and `pw-curated` (derived) |
| Catalog | Glue Data Catalog | schema `lake` in `pwr-db`: sources, feeds, runs, candidates, objects, derivatives |
| Ingestion and orchestration | EventBridge, Step Functions | `pwr-lake`, one worker service in the Researcher stack, with a Postgres job table |
| Bronze | raw zone | `pw-raw` objects plus their capture manifests |
| Silver | cleaned zone | `lake.extractions`, `lake.claims`, `lake.mentions`, and text derivatives (transcripts, OCR) in `pw-curated` |
| Gold | curated zone | the dataset tables in `public`, plus `facts` and `fact_support` |
| Query and reporting | Athena, QuickSight | schema `reporting` (materialized views) and Parquet exports read with DuckDB |
| Access control | Lake Formation | Silo users scoped per bucket; the app's session check on writes |

The data volume (about 600 GB of media, tens of thousands of rows) fits one
Postgres database and one bucket pair. A table format such as Iceberg adds
nothing at that size.

## 1. Sources and feeds

A source is the work a statement comes from: a magazine title, a newspaper, a
book, a website, a YouTube channel, a TV program, an arena ledger, Josh's own
research notes. A feed is a configured way of collecting captures from one
source. Adding a source is two rows, entered on a signed-in page at
`/lake/sources`; a source that needs bespoke parsing also needs an extractor
(section 3).

```
lake.sources
  id, slug, name,
  kind            -- periodical | newspaper | book | website | database_site
                  -- | youtube_channel | tv_program | program | ledger
                  -- | interview | research_note
  default_class   -- primary | secondary | tertiary
  derived_from    -- lake.sources.id, when this source copies another
  terms           -- reuse terms: link_back | by_agreement | public_domain | private_use
  base_url, notes, created_at
lake.feeds
  id, source_id,
  collector       -- youtube_search | youtube_channel | youtube_video | web_crawl
                  -- | rss | archive_org | sheet | drive_folder | upload
  params jsonb    -- the collector's settings: query, eras, URL list, crawl depth
  extractor       -- the extractor name applied to what this feed captures
  schedule        -- cron text, or null for runs started by hand
  auto_capture    -- true: capture every candidate; false: Josh approves each
  enabled, last_run_at, last_status
lake.runs
  id, feed_id, started_at, finished_at, status, counts jsonb, error
lake.candidates
  id, feed_id, run_id, external_id,   -- YouTube id, URL, archive.org identifier
  title, meta jsonb, discovered_at,
  decision        -- pending | approved | rejected
  decided_by, decided_at, object_id   -- set once captured
```

`default_class` follows the `pwr-research` standard. Primary sources were made
at the time by people present: results in a newspaper or a magazine's results
pages, programs, arena ledgers, TV footage. Secondary sources were compiled
later: books, Cagematch, ProFightDB, Wikipedia. A claim can override its
source's class, because one magazine issue holds both a results page and a
retrospective article.

`derived_from` records copying. A Wikipedia title history built from
Cagematch derives from Cagematch, so the two agreeing count as one source for
verification (section 5).

A candidate is a thing a feed found and has not captured: a search result, a
page in a sitemap, an RSS item. It replaces the discovery and approval role of
the Match Index `index` tab. A feed with `auto_capture` off fills a review
list; approving a candidate queues its capture.

## 2. Capture

Collectors write to `pw-raw` under the prefixes `datalake.md` sets
(`youtube/<id>/`, `web/<host>/<date>/`, `scrape/<source>/<date>/`,
`drive/...`, `upload/<date>/`). Beside each object goes a capture manifest,
`<key>.capture.json`:

```
{ "source": "<lake.sources.slug>", "feed_id": 12, "run_id": 340,
  "candidate_id": 9081, "origin_url": "https://...",
  "fetched_at": "2026-12-07T15:40:00Z",
  "collector": "metube", "tool": "yt-dlp <version>",
  "request": { ... }, "sha256": "..." }
```

The manifest travels with the object, so provenance survives a catalog rebuild.
The indexer of `datalake.md` copies it into `lake.objects`, which gains
`source_id`, `feed_id`, `run_id` and `candidate_id`.

| Collector | Calls | Notes |
|---|---|---|
| `youtube_search`, `youtube_channel` | YouTube Data API `search.list`, `playlistItems.list`, `videos.list` | writes candidates; a search costs 100 quota units of the 10,000 each day, so WF-CG7's 8 queries per seed cost 800 |
| `youtube_video` | MeTube `POST /add` on the box, folder `wrestling` | `upload.sh` writes to `pw-raw/youtube/<id>/` (WBK-296) and posts to `pwr-lake` |
| `web_crawl` | Crawl4AI `POST /crawl/job`, webhook `http://pwr-lake:8090/hooks/crawl4ai` | results stay on the box; today they cross n8n Cloud and come back through the tunnel |
| `rss`, `archive_org` | the feed URL, then the item's files | replaces the IA RSS workflow that runs each Monday |
| `sheet` | Google Sheets API, read-only | for lists Josh keeps in sheets |
| `drive_folder` | rclone `gdrive:` on Frontera | for the WRESTLING_ARCHIVE drive and magazine folders |
| `upload` | a file added through `/lake/upload` | scans, photos of programs, files from elsewhere |

## 3. Extraction into claims

A claim is one statement one source makes, with the place in the capture
where it is made. Claims are the silver layer: nothing in them is resolved to
dataset records yet.

```
lake.extractions
  id, object_id, derivative_id,       -- the text read: transcript, OCR, page
  extractor, extractor_version, model, prompt_sha,
  started_at, finished_at, status, claim_count
lake.claims
  id, extraction_id, object_id, source_id,
  source_class    -- copied from the source, or overridden
  locator jsonb   -- { page, column } | { t_start_s, t_end_s } | { url, anchor } | { row }
  excerpt         -- the source's own words, verbatim
  excerpt_found   -- the excerpt was found in the source text by string match
  claim_type      -- see below
  payload jsonb   -- names as written, dates with precision, places, values
  confidence,     -- the extractor's own
  status          -- new | resolved | accepted | rejected
  reviewed_by, reviewed_at, notes
```

Claim types, with their payloads:

| `claim_type` | Payload |
|---|---|
| `promotion_operated` | promotion name, from, to, headquarters town |
| `promotion_ran_in` | promotion, town, from, to |
| `body_membership` | promotion, body (the NWA, for one), from, to |
| `person_name` | person as written, name, kind (ring, legal, billing), from, to, promotion |
| `person_worked` | person, promotion, role, name used, from, to |
| `title_reign` | title as written, champion(s), date won, place, defeated, how won, date lost |
| `title_event` | title, event kind (created, renamed, moved, unified, retired), date, detail |
| `event_held` | promotion, date, venue, town, kind, attendance, gate, TV program |
| `match_result` | event, order, sides with their people, winner, finish, duration, stipulation, title |
| `tv_aired` | program, episode, taped date, aired date, station |

An extractor is a command with one contract: it reads one object or
derivative and prints claims as JSON lines. It can be TypeScript, Python, or a
call to an LLM with a prompt per claim type. The registry is a table:

```
lake.extractors
  name, version, command, accepts   -- content types: text/html, application/pdf, video
  claim_types, notes
```

Existing parsers become extractors: the `bibliography/ingest_*.py` scripts,
the WON 1986 Who's Who reader, and WF-CG8's transcript reader. Each reads its
input from `pw-raw` once WBK-296 is done.

An LLM extractor returns an excerpt with every claim. `excerpt_found` is set by
a string match of that excerpt against the source text. A claim whose excerpt
is not found is held for review and counts toward nothing, which stops a
model's invention from entering the dataset as a sourced fact. A claim from
video without words (a match seen on screen) has no excerpt and counts once
Josh accepts it in review.

## 4. Resolution

Claims name people, promotions, titles and places as the source wrote them.
Resolution links each name to a dataset record.

```
lake.mentions
  id, claim_id, path,       -- where in the payload: "sides[0].people[1]"
  text, entity_type,
  entity_id,                -- null until resolved
  method                    -- alias_exact | alias_fuzzy | reviewer
  score, resolved_at, resolved_by
```

An exact match against the alias tables (`person_names`, `title_aliases`,
promotion names) resolves at once. A fuzzy match above a set score is a
suggestion for review. An unmatched name stays in the review queue at
`/lake/resolve`, where Josh links it or creates the record. The 920
`pending_wrestlers` rows move into this queue.

## 5. Facts and the cross-reference

A fact is one statement about a dataset record, merged across every claim that
makes it. This is the cross-reference layer.

```
facts
  id, entity_type, entity_id, attribute,
  value jsonb,
  valid_from, valid_from_precision, valid_to, valid_to_precision,
  rank            -- preferred | normal | deprecated
  created_at, updated_at
fact_support
  fact_id, claim_id,
  stance          -- supports | contradicts
```

`pwr-lake` merges resolved claims into facts: claims with the same record,
attribute and value support one fact; a claim with a different value starts a
second fact for the same attribute. Both stay, each with its own claims, as the
`pwr-research` standard requires. Josh marks one `preferred` in review; a fact
shown wrong by later research is `deprecated`, with its claims kept.

Verification is computed, in a view, from the rule of 2026-11-29:

- verified when at least one supporting claim is from a primary source, or
  when supporting claims come from two secondary sources that do not derive
  from each other (`lake.sources.derived_from`, followed to the root);
- a supporting claim counts when `excerpt_found` is true or Josh accepted it;
- otherwise unverified.

A disagreement is two facts for the same record and attribute whose periods
overlap. View `reporting.conflicts` lists them for review.

### How the dataset tables use facts

The dataset tables keep their columns, and the app reads them as it does now.
A column holds the value of the `preferred` fact, or the single fact when there
is one, written by `pwr-lake project` after each merge. A table's identity
(its id, the record existing at all) is itself a fact with attribute `exists`,
so a promotion or a reign with no supporting claim is visible as such.

An edit in the app's forms becomes a claim. The form asks for the source being
read (a book and page, a newspaper and date, a URL), creates a
`research_note` claim, or a claim against that source when it is in the
registry, and the merge runs. An edit with no source is a claim from Josh's
`research_note` source, secondary at best, so it stays unverified until a
second source agrees.

Rows in the dataset today carry no claims. A backfill creates one claim per
filled column from a source named for where the row came from
(`legacy:seed_wrestlers`, `legacy:ingest_wwa_world_title`, `legacy:cagematch`),
classed by what that source was. Rows seeded from model knowledge are
`tertiary` and unverified, as the standard already says.

## 6. The dataset model

Every date in the model has a precision beside it: `day`, `month`, `year`,
`decade` or `circa`. A date known to its month or year is stored as the first
day of the period (the Showrunner's Desk convention), and each end of a range
has its own precision.

### Promotions, bodies and territories

`territories` holds the promotion: the business that ran shows. Its name stays
to avoid churn. Changes:

| Table | Holds |
|---|---|
| `territories` | the promotion; gains `kind` (territory, national, outlaw, independent), `inclusion_status`, `inclusion_basis` |
| `promotion_names` | dated names and trading names, replacing `territories.aliases` and the name column of `territory_eras` |
| `bodies` | sanctioning bodies and alliances of promotions, the NWA among them |
| `body_memberships` | promotion, body, from, to |
| `territory_market_runs` | dated towns a promotion ran, as today |
| `markets` | towns, as today |
| `runs` (below) | promoters and bookers, as people with dated roles, replacing `territory_eras.promoter` |

Every promotion found is tracked. Inclusion decides which ones the coverage
reports count. Proposed rule, for Josh to set: a promotion is `included` when
verified facts show any of

1. three or more dated events in one town or a season of shows on a circuit;
2. a TV program;
3. membership in a sanctioning body;
4. a championship it recognized.

A promotion meeting none is a `candidate`: listed, searchable, and outside the
coverage counts. `excluded` is for records found to be duplicates or not a
promotion at all.

### Championships and lineages

| Table | Holds |
|---|---|
| `titles` | the championship, as today |
| `title_aliases` | dated names, as today |
| `title_custody` | title, promotion or body that recognized it, from, to; covers a belt moving between promotions |
| `title_links` | from title, to title, kind (`succeeded_by`, `unified_into`, `split_from`, `revived_as`), date |
| `reigns` | as today, plus `start_method` (won match, awarded, tournament, unification, recognized), `end_method` (lost match, vacated, stripped, retired, unified, recognition ended), `start_match_id`, `end_match_id`, `promotion_id` |
| `reign_participants` | as today; one row per champion, so a tag-team reign has two |

A lineage is the reigns of one title in order, joined through `title_links`
to its predecessors and successors. View `reporting.title_lineage` walks both.
Disputed reigns (two promotions recognizing different champions at once) are
two reign records under two custody periods.

### People

`wrestlers` becomes `people`. Its rows and ids stay.

| Table | Holds |
|---|---|
| `people` | identity: legal name, birth and death dates with precision, hometown |
| `person_names` | ring names, legal names and billing names, each dated, with a promotion when the name was used in one |
| `runs` | person, promotion, role, name used, from, to, kind (`regular`, `touring`, `one_off`); replaces `wrestler_territory_runs` |
| `factions`, `faction_members` | as today, with precision on the member dates |

Roles: `wrestler`, `manager`, `valet`, `referee`, `announcer`,
`commentator`, `interviewer`, `promoter`, `booker`, `trainer`, `personality`.
A person with several roles has a run per role, so a wrestler who became a
booker and then a promoter in one territory has three dated runs there.

### Venues, events and matches

| Table | Holds |
|---|---|
| `venues` | name, town (`markets`), address, coordinates, capacity |
| `venue_names` | dated names |
| `events` | a dated show: promotion, venue (or town when the building is unknown), date with precision, kind (`house`, `tv_taping`, `supercard`, `spot`), attendance, gate |
| `tv_programs`, `tv_episodes` | the program, and each episode with its taped date, aired date and station |
| `matches` | event, order, type, stipulations, time limit, duration, finish (`pin`, `submission`, `dq`, `countout`, `draw`, `time_limit_draw`, `no_contest`), finish text, title |
| `match_sides` | match, side number, faction, result (`win`, `loss`, `draw`, `no_contest`) |
| `match_participants` | match, side number, person, role (`competitor`, `manager`, `valet`, `second`, `referee`, `announcer`), name used, elimination order |
| `videos`, `video_segments` | the video record of `datalake.md`, and the stretch of a video showing one match (start and end seconds) |

`match_sides` handles tag matches, three-ways and battle royals: each side has
a number, and a battle royal is one side per entrant with elimination order.
The Showrunner's Desk has no side number, which is the gap it fills.

The parts of the Desk that serve the fiction stay out: canon levels, storylines and angles,
the scores per year, and the 1957 to 1993 limits.

## 7. Reporting

Schema `reporting` in `pwr-db` holds materialized views, refreshed by
`pwr-lake` after each merge:

| View | Shows |
|---|---|
| `coverage` | per promotion per year: events, matches and reigns known, and the share verified; WBK-1's "complete, partial, unstarted" |
| `title_lineage` | each title's reigns in order across renames, moves and unifications |
| `rosters` | per promotion per year: people and roles from `runs` |
| `conflicts` | facts that disagree, with their sources |
| `source_yield` | per source: claims extracted, resolved, accepted, rejected |
| `unresolved` | names waiting in the resolution queue, by count |

Each night `pwr-lake` exports the gold tables, `facts`, `fact_support` and
`lake.claims` as Parquet to `pw-curated/reporting/<date>/`. DuckDB reads them
from a notebook or the Mac with no access to the database, on the Rivalry Lab
pattern. A dashboard tool is a question for Josh.

## Where things run

| Piece | Runs on | Reaches |
|---|---|---|
| `pwr-lake` worker: scheduler, collectors, extractors, merge, projection, exports | a new service in the Researcher stack, from the `tools` image | `pwr-db` on the `pwr` network; Silo, MeTube, Crawl4AI and Render on `dokploy-network`; the YouTube API and Google APIs outbound |
| Job queue | table `lake.jobs` in `pwr-db`, claimed with `FOR UPDATE SKIP LOCKED` | the Render pattern |
| Hooks from MeTube and Crawl4AI | `http://pwr-lake:8090/hooks/...` on `dokploy-network` | no tunnel and no n8n Cloud in the data path |
| Review pages `/lake/sources`, `/lake/candidates`, `/lake/claims`, `/lake/resolve`, `/lake/conflicts` | the Researcher app, signed in | `pwr-db` |
| Buckets | Silo | user `pw-lake` with access to `pw-raw` and `pw-curated` |

`pwr-lake` is TypeScript in `pwr-web/lake/`, so it shares the Drizzle schema
with the app. Extractors in Python run as commands inside the same image.

## What happens to today's pieces

| Today | Becomes |
|---|---|
| Match Index `seeds` (58 rows, 12 active) | 58 `youtube_search` feeds, 12 enabled, the notes kept |
| Match Index `index` (4,682 rows) | `lake.candidates`; `active` TRUE becomes approved, blank becomes pending, and FALSE becomes rejected unless the video has rows in `matches`, which marks it approved and read |
| Match Index `matches` (761 rows) | `match_result` claims from the `wf-cg8-transcript` extractor, with the timestamps as locators; unverified until reviewed |
| Match Index `crawls` and `pw-datalake/web/` | `lake.objects` from the copy into `pw-raw` |
| Match Index `assemblies`, `scripts`, `metrics` | stay in the sheet; Friday Night Fury is outside the lake |
| WF-CG7 (search), WF-CG8 (transcripts), WF-CG9 (download) | `youtube_search` collector, `wf-cg8-transcript` extractor, `youtube_video` collector; the workflows are turned off once each replacement runs |
| WF-C4A-SUBMIT and WF-C4A | `web_crawl` feeds and the on-box hook; the n8n form can stay as a way to queue a one-off crawl |
| IA magazine RSS workflow and the Periodical Catalog sheet | an `archive_org` feed for `wrestlingmagazinesmisc` |
| `gwp_infra/scripts/ingest-publication`, `yt-utils/tools/magazines_to_silo.py` | the `upload` and `drive_folder` collectors |
| `bibliography/ingest_*.py` | extractors reading from `pw-raw/scrape/` |
| `research_sources` (35 rows) | `lake.sources` |
| `pending_wrestlers` (920 rows) | the resolution queue |
| WF-CG12 (Render job reports) | unchanged |

## Order of work

The WBK-291 tasks come first; they make the buckets, copy the captures, route
MeTube into `pw-raw`, and build the catalog and indexer (WBK-294 to WBK-297).
Then, each its own task:

1. `lake.sources`, `feeds`, `runs`, `candidates`, `jobs`, and the `pwr-lake`
   service with its scheduler; `/lake/sources` and `/lake/candidates`.
2. Move the Match Index `seeds` and `index` into feeds and candidates; the
   `youtube_search` and `youtube_video` collectors; WF-CG7 and WF-CG9 off.
3. The `web_crawl` collector and the on-box Crawl4AI hook. Crawl4AI's
   `config.yml` goes into gwp_infra so a rebuild keeps it.
4. `lake.extractors`, `extractions`, `claims`, `mentions`; the excerpt check;
   `/lake/claims` and `/lake/resolve`; `pending_wrestlers` moved in.
5. `facts`, `fact_support`, the verification view, `pwr-lake project`; the
   backfill of today's rows as legacy claims.
6. A first full slice: the two WWA Indianapolis titles and their 131 reigns,
   cross-referenced between Cagematch and one primary source, through claims
   to facts to `reigns`.
7. `people`, `person_names`, `runs`.
8. Promotion inclusion, `bodies`, `promotion_names`, `title_custody`,
   `title_links`, the reign methods.
9. `venues`, `events`, `tv_programs`, `matches`, `match_sides`,
   `match_participants`, `video_segments`; the 761 transcript claims
   promoted through review.
10. Schema `reporting` and the Parquet export.

## Questions for Josh

1. Scope: which years and countries count? The data today runs from the
   territory era into the 1990s, most of it North American. A scope sets what the
   coverage report measures; collection outside it can still happen.
2. Inclusion: is the four-test rule in section 6 right, and is three events
   the right threshold?
3. Facts: approve the fact layer with the dataset tables as projections of
   preferred facts? The other way is citations attached to dataset rows, with
   no `facts` table; it is less to build and gives up the merge, the
   disagreement list and computed verification.
4. Orchestration: move lake collection from n8n Cloud to `pwr-lake` on
   Frontera, with n8n kept for notifications and one-off forms?
5. The Match Index sheet: retire it as the control surface once its rows are
   in `lake.candidates`, or keep it in sync for a while?
6. Independence: does two secondary sources mean two sources that do not
   derive from each other, as proposed?
7. LLM extraction: which model, and is OpenRouter still the route? The design
   counts an LLM-made claim toward verification when its excerpt is found in
   the source, or when Josh accepts it.
8. Reporting: are the `reporting` views and Parquet exports enough, or is a
   dashboard tool (Metabase) wanted on Frontera?
9. Naming: rename `wrestlers` to `people`, and keep `territories` as the
   promotion table's name?
