# Datalake design: sources, captures, claims, facts

Status: the raw, indexed, cleaned and official stages were approved by Josh on
2026-11-29 (Kaneo WBK-292, under epic WBK-291). Sources and feeds, claims,
facts, the dataset model and reporting were added on 2026-12-07 (WBK-373),
simplified the same day at Josh's request, and wait on his answers to the
questions at the end. Nothing here is built.

## Problem

The material behind the dataset arrives from many places and goes straight to
wherever it was saved. On 2026-11-29 it sat in:

| Place | What | Count | Size |
|---|---|---|---|
| Silo `pw-datalake/downloads` | YouTube downloads with yt-dlp `.info.json` | 101 videos | 15.7 GB |
| Silo `pw-datalake/commercials` | TV commercial clips, by year 1984 to 1999 | 758 videos | 13.0 GB |
| Silo `unprocessed` | MeTube downloads not filed as wrestling | 62 videos | 12.1 GB |
| Silo `pw-datalake/masters`, `episodes` | Friday Night Fury masters, cue sheets, teasers | ~25 | ~7 GB |
| Silo `pw-datalake/publications` | Magazine PDFs with `issue.json` and covers | 785 PDFs | 18.8 GB |
| Drive WRESTLING_ARCHIVE `downloads` | YouTube downloads, title in the file name, no metadata | 1,243 videos | 349 GB |
| Drive WRESTLING_ARCHIVE `restored`, `masters`, `matches`, `commercials` | restorations, Fury masters, matches cut from shows, clips | ~110 | 98 GB |
| Drive My Drive `BACKGROUND_RESEARCH/Magazines` | Magazine PDFs, 770 of them byte-identical to Silo's | 772 PDFs | 17.4 GB |
| `bibliography/*.tsv`, `*.json` in this repository | Captured source pages for the ingest scripts | | |

No list says what each file is, where it came from, whether it duplicates
another, or whether anyone has checked it. Some videos are not wrestling
(book promotions, review shows, a video-game playthrough). The ingest scripts
write from a scrape straight into the dataset tables, so a bad scrape becomes
dataset rows with nothing in between. The WWA Indianapolis import had to be
rolled back for that reason (`bibliography/rollback_wwa_ingestion.py`).

A dataset row carries one `source_url` at most. Nothing records which passage
of which source states a fact, which other sources agree, or where they
disagree.

The services that collect material on 2026-12-07:

| Piece | What it is | Where |
|---|---|---|
| Silo | MinIO fork, the S3 store | Frontera; `http://silo:9000` on the box, `https://s3.frontera.xmag.us` on the LAN, `https://s3.xmag.us` through the tunnel |
| MeTube | the yt-dlp front end; `upload.sh` copies each download and its `info.json` to Silo, then calls the WF-CG9 webhook | Frontera, `http://metube:8081` |
| Crawl4AI | the web scraper; jobs at `POST /crawl/job`, results pushed to a webhook | Frontera, `http://crawl4ai:11235`; its config file is outside git |
| Render | the ffmpeg job queue (probes, transcodes, extracts) on a Postgres jobs table | Frontera, `http://render:8000` |
| n8n | nine workflows in the "Pro Wrestling" folder | n8n Cloud, reaching Frontera through Access-protected tunnel names |
| Pro Wrestling Match Index | Google Sheet: `seeds` (58 YouTube search seeds), `index` (4,682 candidate videos), `matches` (761 matches an LLM read from transcripts), `crawls`, plus Fury production tabs | Google Drive |
| Periodical Catalog | Google Sheet fed each Monday from the archive.org `wrestlingmagazinesmisc` RSS | Google Drive |
| Researcher database | `pwr-db`, Postgres 17; 403 territories, 348 wrestlers, 920 pending names, 2 titles with 131 reigns, 1,606 periodical issues, 35 research sources | Frontera |

The Match Index sheet is the pipeline's control surface, and its `active`
column carries two meanings. WF-CG9 downloads a video when `active` is TRUE
and reads FALSE as rejected. WF-CG8 sets `active` to FALSE once it has read a
video's matches. A video whose matches were read is never downloaded.

## The layers

| Layer | Where it lives | What happens there | Changes allowed | AWS counterpart |
|---|---|---|---|---|
| Sources and feeds | schema `lake` in `pwr-db` | Each source and each configured way of collecting from it | Edited by Josh on `/lake/sources` | Glue Data Catalog, EventBridge schedules |
| 1. Raw | Silo bucket `pw-raw` | A captured file is stored exactly as it arrived, with its capture manifest | Add only. Nothing is edited. A delete needs Josh's approval. | S3 raw zone |
| 2. Indexed | `lake.objects` | One row per raw file: hash, size, type, technical facts, source, duplicates | Written by the indexer | Glue crawler |
| 3. Cleaned | Silo bucket `pw-curated`, plus review rows in the catalog | Classified, described, converted to web formats, cut into matches, transcribed; reviewed by Josh | Rebuilt from raw whenever a step changes | S3 curated zone |
| 4. Claims | `lake.claims`, `lake.mentions` | What each capture says, one statement per row, tied to a place in the capture | Rebuilt from raw and cleaned whenever an extractor changes | silver tables |
| 5. Official | `facts`, `fact_support` and the dataset tables in `public` | Claims merged into facts, each verified or unverified; the dataset tables hold the value most sources give | Only through the merge and projection step, which logs what it wrote | gold tables |
| Reporting | schema `reporting`, Parquet in `pw-curated/reporting/` | Coverage, lineages, rosters, source scores | Rebuilt after each merge | Athena, QuickSight |

A step reads only from the stage before it, so a mistake at any stage is
redone from the stage below, and raw is never at risk.

The data volume (about 600 GB of media, tens of thousands of rows) fits one
Postgres database and one bucket pair. A table format such as Iceberg adds
nothing at that size.

## Sources and feeds

A source is the work a statement comes from: a magazine title, a newspaper, a
book, a website, a YouTube channel, a TV program, an arena ledger, Josh's own
research notes. A feed is a configured way of collecting captures from one
source. Adding a source is two rows, entered on a signed-in page at
`/lake/sources`; a source that needs bespoke parsing also needs an extractor
(stage 4).

```
lake.sources
  id, slug, name,
  kind            -- periodical | newspaper | book | website | database_site
                  -- | youtube_channel | tv_program | program | ledger
                  -- | interview | research_note
  class           -- primary | secondary | none
  terms           -- reuse terms: link_back | by_agreement | public_domain | private_use
  base_url, notes, created_at,
  agreement_pct, agreement_n, verified_pct, scored_at   -- the source score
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

`class` follows the `pwr-research` standard. Primary sources were made at the
time by people present: results in a newspaper or a magazine's results pages,
programs, arena ledgers, TV footage. Secondary sources were compiled later:
books, Cagematch, ProFightDB, Wikipedia. `none` holds statements nothing
backs: rows seeded from model knowledge, and edits saved without a source.
Their claims are stored and shown, and count toward no verification. A claim
can override its source's class, because one magazine issue holds both a
results page and a retrospective article.

Each source carries a score, shown on its record at `/lake/sources` and
refreshed after each merge:

- `agreement_pct`: of the facts the source states that another source also
  covers, the share where the other source gives the same value.
  `agreement_n` is how many facts were compared, and shows beside the
  percentage, since 4 comparisons and 400 read differently.
- `verified_pct`: of the facts the source states, the share that are
  verified.

The score is for judging a source. It plays no part in verifying a fact.

A candidate is a thing a feed found and has not captured: a search result, a
page in a sitemap, an RSS item. It replaces the discovery and approval role of
the Match Index `index` tab. A feed with `auto_capture` off fills the candidate
list on `/lake`; approving a candidate queues its capture.

| Collector | Calls | Notes |
|---|---|---|
| `youtube_search`, `youtube_channel` | YouTube Data API `search.list`, `playlistItems.list`, `videos.list` | writes candidates; a search costs 100 of the 10,000 quota units each day, so WF-CG7's 8 queries per seed cost 800 |
| `youtube_video` | MeTube `POST /add` on the box, folder `wrestling` | `upload.sh` writes to `pw-raw/youtube/<id>/` and posts to `pwr-lake` |
| `web_crawl` | Crawl4AI `POST /crawl/job`, webhook `http://pwr-lake:8090/hooks/crawl4ai` | results stay on the box; today they cross n8n Cloud and come back through the tunnel |
| `rss`, `archive_org` | the feed URL, then the item's files | replaces the IA RSS workflow that runs each Monday |
| `sheet` | Google Sheets API, read-only | for lists Josh keeps in sheets |
| `drive_folder` | rclone `gdrive:` on Frontera | for the WRESTLING_ARCHIVE drive and magazine folders |
| `upload` | a file added through `/lake/upload` | scans, photos of programs, files from elsewhere |

## 1. Raw

Bucket `pw-raw` on Silo, keyed by where the file came from:

| Prefix | Holds |
|---|---|
| `youtube/<video-id>/` | the media file and `info.json` from yt-dlp |
| `drive/<shared-drive>/<path>` | a file copied from Google Drive, path kept |
| `upload/<YYYY-MM-DD>/<name>` | a file added by hand |
| `web/<host>/<YYYY-MM-DD>/` | a captured page: HTML, extracted Markdown, `meta.json` |
| `scrape/<source>/<YYYY-MM-DD>/` | the TSV, JSON or HTML an ingest script parses |

Beside each object goes a capture manifest, `<key>.capture.json`, so
provenance travels with the file and survives a catalog rebuild:

```
{ "source": "<lake.sources.slug>", "feed_id": 12, "run_id": 340,
  "candidate_id": 9081, "origin_url": "https://...",
  "fetched_at": "2026-12-07T15:40:00Z",
  "collector": "metube", "tool": "yt-dlp <version>",
  "request": { ... }, "sha256": "..." }
```

Rules:

- MeTube's `upload.sh` (gwp_infra `metube/`) writes `youtube/<id>/` instead
  of routing by folder to `pw-datalake/downloads` or `unprocessed`. The
  folder a download was filed under is kept in the catalog as a hint.
- An ingest script saves its capture under `scrape/` before it parses it, and
  records which capture it read.
- A Silo user `pw-lake` with write access to `pw-raw` and `pw-curated` only,
  on the pattern of the `kaneo` and `desk-backup` users.

## 2. Indexed

An indexer runs on Frontera, next to Silo, so 560 GB never crosses the
network to the Mac. It lists `pw-raw`, and for each key it has no row for:

1. Reads the size and computes SHA-256.
2. Runs `ffprobe` on media (duration, resolution, codecs) and `pdfinfo` on PDFs
   (page count).
3. Takes a thumbnail at 10% of a video's length, or renders the first page of
   a PDF, into `pw-curated/thumbs/<object-id>.jpg`.
4. Parses the metadata that came with the file: the capture manifest, yt-dlp
   `info.json` (title, channel, upload date, description, source URL), a
   Drive file name of the form `<id> — <title>.mp4`, or `issue.json`.
5. For a YouTube video with no `info.json`, which covers the 1,243 Drive
   downloads, fetches the metadata by its id with
   `yt-dlp --skip-download --write-info-json` and stores it beside the file in
   `pw-raw/youtube/<id>/info.json`. The same fetch records whether the
   original is still online, since a deleted or private video answers with an
   error. The metadata is captured for every video because the original URL
   may become the way to watch it.
6. Marks a duplicate when the hash matches another row, or when the YouTube id
   matches with a different hash (a second download of the same video).

Catalog tables, in a schema of their own so a dataset refresh can leave them
alone:

```
lake.objects
  id, bucket, key, sha256, size_bytes, content_type,
  source_id, feed_id, run_id, candidate_id,   -- from the capture manifest
  source_kind      -- youtube | drive | upload | web | scrape
  external_id      -- the YouTube id, the Drive file id, the page URL
  source_url, source_title, source_channel, source_published_at,
  captured_at, filed_under,          -- MeTube folder or Drive path
  duration_s, width, height, video_codec, audio_codec, pages,
  thumbnail_key, raw_meta jsonb,
  source_available, source_checked_at,  -- is the original still online
  duplicate_of     -- lake.objects.id
  stage            -- indexed | reviewed | cleaned | promoted | dropped
lake.reviews
  object_id, decision, kind, notes, guessed jsonb, decided_at, decided_by
lake.derivatives
  object_id, purpose, bucket, key, made_by, made_at
                   -- web MP4, a cut match, a transcript, OCR text
lake.promotions
  fact_id, target_table, target_id, target_column, promoted_at, promoted_by
```

## 3. Cleaned

Machine steps, each writing to `pw-curated` and recording a
`lake.derivatives` row:

- Classify each video: match, full TV show, interview or promo, commercial,
  documentary, not wrestling. The first pass reads the title, channel and
  description; Josh's review corrects it.
- Guess promotion, date and wrestlers from the title and description, matched
  against `territories`, `people` and `titles`. Guesses are stored in
  `lake.reviews.guessed` and are not dataset facts.
- Convert to a web format: H.264 MP4 with `+faststart` for every video kept.
  About 180 of today's videos are `.mkv`, and the six `restored/` files are
  ProRes-sized `.mov`.
- Cut single matches out of full shows, from start and end times entered in
  review (the Drive `matches/` folder already names files this way:
  `<id>__<start>-<end>__<slug>.mp4`).
- Make text from what has words: a timestamped transcript for each kept
  video, OCR text per page for each magazine PDF. Extractors read these.

Conversion and cutting go to Render, the ffmpeg job queue on Frontera, which
already has `/probes`, `/transcodes` and `/extracts`. Its outputs are fenced to
`productions/*/prep/`, so it needs a `web-h264` profile and `pw-curated/` added
to its allowed prefixes (a change in yt-utils).

The human step is a review page in the Researcher app at `/lake`, signed in.
One row per video: thumbnail, title, channel, length, source, the guessed kind,
promotion, date and wrestlers, and a player for the web copy once one exists.
Josh marks each one keep, drop or not wrestling, corrects the guesses, and
enters match start and end times. Filters by stage, kind, channel and source.
A drop is recorded in `lake.reviews` and moves nothing. The list of drops
becomes a deletion list for Josh to approve; once he approves it, those files
are deleted from `pw-raw`. The original copies in Silo `pw-datalake`,
`unprocessed` and the Drive are kept.

## 4. Claims

A claim is one statement one source makes, with the place in the capture
where it is made. Nothing in a claim is resolved to dataset records yet.

```
lake.extractors
  name, version, command, accepts   -- content types: text/html, application/pdf, video
  claim_types, notes
lake.extractions
  id, object_id, derivative_id,       -- the text read: transcript, OCR, page
  extractor, extractor_version, model, prompt_sha,
  started_at, finished_at, status,
  claim_count, dropped_count          -- dropped: excerpt not found
lake.claims
  id, object_id, source_id,
  extraction_id   -- null for a claim a person entered
  source_class    -- copied from the source, or overridden
  locator jsonb   -- { page, column } | { t_start_s, t_end_s } | { url, anchor } | { row }
  excerpt         -- the source's own words, verbatim; null for a claim seen on video
  claim_type      -- see below
  payload jsonb   -- names as written, dates with precision, places, values
  entered_by, created_at, notes
```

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
call to an LLM with a prompt per claim type. Existing parsers become
extractors: the `bibliography/ingest_*.py` scripts, the WON 1986 Who's Who
reader, and WF-CG8's transcript reader, each reading its input from `pw-raw`.

An LLM extractor returns an excerpt with every claim, and the excerpt is
matched as a string against the source text. A claim whose excerpt is not
found is dropped and counted in `dropped_count`, which stops a model's
invention from entering the dataset as a sourced fact. Claims carry no review
status: a stored claim counts. A claim from video without words (a match seen
on screen) has no excerpt; Josh enters it on the video's page with its start
and end times.

### Resolution

Claims name people, promotions, titles and places as the source wrote them.
Resolution links each name to a dataset record.

```
lake.mentions
  id, claim_id, path,       -- where in the payload: "sides[0].people[1]"
  text, entity_type,
  entity_id,                -- null until resolved
  resolved_at, resolved_by  -- resolved_by is null when an alias matched
```

An exact match against the alias tables (`person_names`, `title_aliases`,
`promotion_names`) resolves at once. Every other name waits in the list at
`/lake/names`, with the closest aliases shown as suggestions, where Josh links
it or creates the record. The 920 `pending_wrestlers` rows move into this
list.

## 5. Official

### Facts and the cross-reference

A fact is one statement about a dataset record, merged across every claim that
makes it.

```
facts
  id, entity_type, entity_id, attribute,
  value jsonb,
  valid_from, valid_from_precision, valid_to, valid_to_precision,
  verified        -- computed by the rule below
  source_count    -- distinct sources with a claim for this value
  created_at, updated_at
fact_support
  fact_id, claim_id
```

The merge joins resolved claims into facts: claims with the same record,
attribute and value support one fact; a claim with a different value starts a
second fact for the same attribute. Both stay, each with its own claims, as the
`pwr-research` standard requires. No value is marked preferred or deprecated
by hand. A value later research shows wrong is answered by a claim from the
source that shows it.

A fact has two states, from the rule of 2026-11-29:

- verified: its claims include one from a primary source, or claims from two
  different secondary sources;
- unverified: every other fact.

The merge recomputes `verified` and `source_count` for each fact it touches.

A disagreement is two facts for the same record and attribute whose periods
overlap. The record's page shows the value the app uses and lists the other
beside it, with the sources behind each.

### Merge and projection

Merge and projection are a step run on purpose, from `/lake` or the command
line, never on a schedule. For each dataset table column the projection
writes the fact with the highest `source_count`; on a tie, the verified one;
on a further tie, the column keeps the value it has. It logs each write in
`lake.promotions`. The app reads the dataset tables as it does now. A
record's existence is itself a fact with attribute `exists`, so a promotion or
a reign with no supporting claim shows as such.

An edit in the app's forms becomes a claim. The form asks for the source being
read (a book and page, a newspaper and date, a URL) and creates a claim
against that source, or, when none is given, against the source `unsourced`
(class `none`); the merge then runs for that record. An edit with no source
shows in the app and stays unverified until a real source backs it.

Rows in the dataset today carry no claims. A backfill creates one claim per
filled column from a source named for where the row came from
(`legacy:seed_wrestlers`, `legacy:ingest_wwa_world_title`, `legacy:cagematch`),
classed by what that source was. Rows seeded from model knowledge get the
source `legacy:model_knowledge`, class `none`, and stay unverified, as the
standard already says.

### Videos and magazines

- A kept video becomes a `videos` row (new table): title, kind, air or event
  date with its precision, promotion (`territory_id`), the `lake.objects` id,
  the original's URL and channel, and the web copy's key when one exists.
  `video_segments` ties a stretch of a video (start and end seconds) to a
  match, and `video_appearances` links a video to the people in it.
- Playback has three possible sources, and a `videos` row carries what each
  needs: the web copy in `pw-curated`, a link to the original on YouTube, or a
  self-hosted video service added later. The player picks whichever the row
  has.
- A video can count as a primary source for what it shows, judged per video
  in review.
- A magazine PDF links to its `periodical_issues` row through a new
  `pdf_object_id`, replacing `drive_pdf_path`, whose 37 values point at a
  folder that no longer exists. An issue is also a source of claims, through
  its OCR text.

## The dataset model

Every date in the model has a precision beside it: `day`, `month`, `year`,
`decade` or `circa`. A date known to its month or year is stored as the first
day of the period (the Showrunner's Desk convention), and each end of a range
has its own precision.

### Promotions, bodies and territories

`territories` holds the promotion: the business that ran shows. Its name stays
to avoid churn.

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

`match_sides` handles tag matches, three-ways and battle royals: each side has
a number, and a battle royal is one side per entrant with elimination order.
The Showrunner's Desk has no side number, which is the gap it fills. The parts
of the Desk that serve the fiction stay out: canon levels, storylines and
angles, the scores per year, and the 1957 to 1993 limits.

## Reporting

Schema `reporting` in `pwr-db` holds materialized views, refreshed after each
merge:

| View | Shows |
|---|---|
| `coverage` | per promotion per year: events, matches and reigns known, and the share verified; WBK-1's "complete, partial, unstarted" |
| `title_lineage` | each title's reigns in order across renames, moves and unifications |
| `rosters` | per promotion per year: people and roles from `runs` |
| `source_scores` | per source: claims, facts stated, agreement rate with its count, share verified, claims dropped by the excerpt check |
| `unresolved` | names waiting at `/lake/names`, by count |

Each night `pwr-lake` exports the dataset tables, `facts`, `fact_support` and
`lake.claims` as Parquet to `pw-curated/reporting/<date>/`. DuckDB reads them
from a notebook or the Mac with no access to the database, on the Rivalry Lab
pattern.

## Where things run

| Piece | Runs on | Reaches |
|---|---|---|
| Raw and curated buckets | Silo, Frontera | `http://silo:9000` on the box, `https://s3.frontera.xmag.us` from the Mac |
| `pwr-lake`: scheduler, collectors, indexer, extractors, merge, projection, exports | a worker service in the Researcher stack on Frontera, from the `tools` image | `pwr-db` on the `pwr` network; Silo, MeTube, Crawl4AI and Render on `dokploy-network`; the YouTube and Google APIs outbound |
| Job queue | table `lake.jobs` in `pwr-db`, claimed with `FOR UPDATE SKIP LOCKED` | the Render pattern |
| Hooks from MeTube and Crawl4AI | `http://pwr-lake:8090/hooks/...` on `dokploy-network` | no tunnel and no n8n Cloud in the data path |
| Conversion and cuts | Render on Frontera | Silo |
| Pages `/lake` (videos and candidates), `/lake/sources`, `/lake/names`, and the player | the Researcher app on Frontera, signed in for review, open for viewing | the database, and web copies through short-lived Silo links |

`pwr-lake` is TypeScript in `pwr-web/lake/`, so it shares the Drizzle schema
with the app. Extractors in Python run as commands inside the same image.

### The database that takes writes

Frontera's `pwr-db` takes every write: the ingest scripts, the MCP server, the
app and `pwr-lake` all connect to it. Josh chose this on 2026-11-29, and the
Mac copy is retired.

## What happens to today's pieces

| Today | Becomes |
|---|---|
| Silo `pw-datalake/downloads`, `unprocessed`, the WRESTLING_ARCHIVE Drive, the magazine PDFs | copies in `pw-raw`; the originals stay where they are |
| Match Index `seeds` (58 rows, 12 active) | 58 `youtube_search` feeds, 12 enabled, the notes kept |
| Match Index `index` (4,682 rows) | `lake.candidates`; `active` TRUE becomes approved, blank becomes pending, and FALSE becomes rejected unless the video has rows in `matches`, which marks it approved and read |
| Match Index `matches` (761 rows) | `match_result` claims from the `wf-cg8-transcript` extractor, with the timestamps as locators; a claim whose excerpt is not in its transcript is dropped |
| Match Index `crawls` and `pw-datalake/web/` | `lake.objects` from the copy into `pw-raw` |
| Match Index `assemblies`, `scripts`, `metrics` | stay in the sheet; Friday Night Fury is outside the lake |
| WF-CG7 (search), WF-CG8 (transcripts), WF-CG9 (download) | `youtube_search` collector, `wf-cg8-transcript` extractor, `youtube_video` collector; each workflow is turned off once its replacement runs |
| WF-C4A-SUBMIT and WF-C4A | `web_crawl` feeds and the on-box hook; the n8n form can stay as a way to queue a one-off crawl |
| IA magazine RSS workflow and the Periodical Catalog sheet | an `archive_org` feed for `wrestlingmagazinesmisc` |
| `gwp_infra/scripts/ingest-publication`, `yt-utils/tools/magazines_to_silo.py` | the `upload` and `drive_folder` collectors |
| `bibliography/ingest_*.py` | extractors reading from `pw-raw/scrape/` |
| `research_sources` (35 rows) | `lake.sources` |
| `pending_wrestlers` (920 rows) | the `/lake/names` list |
| WF-CG12 (Render job reports) | unchanged |

## Order of work

Each item is its own task under WBK-291. Items 2 to 8 have tasks (WBK-294 to
WBK-300), and WBK-301 links magazine PDFs to their issues; the rest get tasks
once Josh answers the questions below.

1. Move every write to Frontera's database (done: `pwr-db` is the one
   database).
2. Buckets `pw-raw` and `pw-curated`, Silo user `pw-lake`.
3. Copy the existing captures into `pw-raw` with `rclone copy` and
   `rclone check`: Silo `pw-datalake/downloads`, `unprocessed`, the
   WRESTLING_ARCHIVE Drive, the magazine PDFs. The originals stay where they
   are. The Friday Night Fury masters and episode files stay out.
4. MeTube writes to `pw-raw/youtube/` with a capture manifest.
5. `lake.objects` and the other catalog tables, and the indexer, as the first
   job of the `pwr-lake` service.
6. Review page at `/lake`.
7. Render profile and prefix; web copies for kept videos.
8. `videos`, `video_segments` and `video_appearances` tables, promotion,
   player.
9. `lake.sources`, `feeds`, `runs`, `candidates`, `jobs`, and the
   `pwr-lake` scheduler; `/lake/sources` and the candidate list on `/lake`.
10. Move the Match Index `seeds` and `index` into feeds and candidates; the
    `youtube_search` and `youtube_video` collectors; WF-CG7 and WF-CG9 off.
11. The `web_crawl` collector and the on-box Crawl4AI hook. Crawl4AI's
    `config.yml` goes into gwp_infra so a rebuild keeps it.
12. `lake.extractors`, `extractions`, `claims`, `mentions`; the excerpt check;
    transcripts and OCR as derivatives; `/lake/names`; `pending_wrestlers`
    moved in.
13. `facts`, `fact_support`, verification, merge and projection, source
    scores; the backfill of today's rows as legacy claims.
14. A first full slice: the two WWA Indianapolis titles and their 131 reigns,
    cross-referenced between Cagematch and one primary source, through claims
    to facts to `reigns`.
15. `people`, `person_names`, `runs`.
16. Promotion inclusion, `bodies`, `promotion_names`, `title_custody`,
    `title_links`, the reign methods.
17. `venues`, `events`, `tv_programs`, `matches`, `match_sides`,
    `match_participants`; the 761 transcript claims merged.
18. Schema `reporting` and the Parquet export.

## Decisions, 2026-11-29

1. Write database: Frontera for everything.
2. Bucket names: `pw-raw` and `pw-curated`.
3. Originals: kept. Copying a file into `pw-raw` removes nothing.
4. Dropped videos: deleted from `pw-raw` once Josh approves the deletion list.
5. A video of a match can be a primary source for it.
6. Viewers: anyone using pwr. A self-hosted video service, or links to the
   originals, may serve playback later, so the metadata of every video is
   captured.
7. Friday Night Fury masters and episode files: not in the lake.

## Decisions, 2026-12-07

1. A fact is verified or unverified, and nothing else. No ranks, no preferred
   value chosen by hand, no review status on claims.
2. Each source carries a score: its agreement rate with other sources, with
   the count compared, and the share of its facts that are verified. The
   score informs; it verifies nothing.

## Questions for Josh, 2026-12-07

1. Scope: which years and countries count? The data today runs from the
   territory era into the 1990s, most of it North American. A scope sets what
   the coverage report measures; collection outside it can still happen.
2. Inclusion: is the four-test rule for promotions right, and is three events
   the right threshold?
3. Orchestration: move lake collection from n8n Cloud to `pwr-lake` on
   Frontera, with n8n kept for notifications and one-off forms?
4. The Match Index sheet: retire it as the control surface once its rows are
   in `lake.candidates`, or keep it in sync for a while?
5. LLM extraction: which model, and is OpenRouter still the route?
6. Reporting: are the `reporting` views and Parquet exports enough, or is a
   dashboard tool (Metabase) wanted on Frontera?
7. Naming: rename `wrestlers` to `people`, and keep `territories` as the
   promotion table's name?
