# Datalake design: raw, indexed, cleaned, official

Status: questions answered by Josh on 2026-11-29 (Kaneo WBK-292, under epic
WBK-291). Nothing here is built.
The Scrubbing section was added on 2026-12-07 (WBK-373).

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

## The four stages

| Stage | Where it lives | What happens there | Changes allowed |
|---|---|---|---|
| 1. Raw | Silo bucket `pw-raw` | A captured file is stored exactly as it arrived, with whatever metadata came with it | Add only. Nothing is edited. A delete needs Josh's approval. |
| 2. Indexed | Catalog tables `lake_*` in the Researcher database | One row per raw file: hash, size, type, technical facts, source, duplicates | Written by the indexer |
| 3. Cleaned | Silo bucket `pw-curated`, plus review rows in the catalog | Classified, described, converted to web formats, cut into matches; reviewed by Josh | Rebuilt from raw whenever a step changes |
| 4. Official | The dataset tables (`wrestlers`, `titles`, `periodical_issues`, new `videos`) | Records that meet the standard in the `pwr-research` skill | Only through the promotion step, which logs what it wrote |

A step reads only from the stage before it, so a mistake at any stage is
redone from the stage below, and raw is never at risk.

### 1. Raw

Bucket `pw-raw` on Silo, keyed by where the file came from:

| Prefix | Holds |
|---|---|
| `youtube/<video-id>/` | the media file and `info.json` from yt-dlp |
| `drive/<shared-drive>/<path>` | a file copied from Google Drive, path kept |
| `upload/<YYYY-MM-DD>/<name>` | a file added by hand |
| `web/<host>/<YYYY-MM-DD>/` | a captured page: HTML, extracted Markdown, `meta.json` |
| `scrape/<source>/<YYYY-MM-DD>/` | the TSV, JSON or HTML an ingest script parses |

Rules:

- MeTube's `upload.sh` (gwp_infra `metube/`) writes `youtube/<id>/` instead
  of routing by folder to `pw-datalake/downloads` or `unprocessed`. The
  folder a download was filed under is kept in the catalog as a hint.
- An ingest script saves its capture under `scrape/` before it parses it, and
  records which capture it read.
- A Silo user `pw-lake` with write access to `pw-raw` and `pw-curated` only,
  on the pattern of the `kaneo` and `desk-backup` users.

### 2. Indexed

An indexer runs on Frontera, next to Silo, so 560 GB never crosses the
network to the Mac. It lists `pw-raw`, and for each key it has no row for:

1. Reads the size and computes SHA-256.
2. Runs `ffprobe` on media (duration, resolution, codecs) and `pdfinfo` on PDFs
   (page count).
3. Takes a thumbnail at 10% of a video's length, or renders the first page of
   a PDF, into `pw-curated/thumbs/<object-id>.jpg`.
4. Parses the metadata that came with the file: yt-dlp `info.json` (title,
   channel, upload date, description, source URL), a Drive file name of the
   form `<id> — <title>.mp4`, or `issue.json`.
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
  source_kind      -- youtube | drive | upload | web | scrape
  source_id        -- the YouTube id, the Drive file id, the page URL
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
                   -- web MP4, a cut match, a transcript
lake.promotions
  object_id, target_table, target_id, promoted_at, promoted_by
```

### 3. Cleaned

Machine steps, each writing to `pw-curated` and recording a
`lake.derivatives` row:

- Classify each video: match, full TV show, interview or promo, commercial,
  documentary, not wrestling. The first pass reads the title, channel and
  description; Josh's review corrects it.
- Guess promotion, date and wrestlers from the title and description, matched
  against `territories`, `wrestlers` and `titles`. Guesses are stored in
  `lake.reviews.guessed` and are not dataset facts.
- Convert to a web format: H.264 MP4 with `+faststart` for every video kept.
  About 180 of today's videos are `.mkv`, and the six `restored/` files are
  ProRes-sized `.mov`.
- Cut single matches out of full shows, from start and end times entered in
  review (the Drive `matches/` folder already names files this way:
  `<id>__<start>-<end>__<slug>.mp4`).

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

### 4. Official

Promotion is a script run on purpose, never on a schedule. For each reviewed
object marked keep, it writes or updates the dataset rows and a
`lake.promotions` row:

- A video becomes a `videos` row (new table): title, kind, air or event date
  with its precision, promotion (`territory_id`), the `lake.objects` id, the
  original's URL and channel, and the web copy's key when one exists. A
  `video_appearances` table links it to `wrestlers`. Cards, matches and events
  wait for those entities to exist in the schema.
- Playback has three possible sources, and a `videos` row carries what each
  needs: the web copy in `pw-curated`, a link to the original on YouTube, or a
  self-hosted video service added later. The player picks whichever the row
  has.
- A video can count as a primary source for what it shows, judged per video
  in review.
- A magazine PDF links to its `periodical_issues` row through a new
  `pdf_object_id`, replacing `drive_pdf_path`, whose 37 values point at a
  folder that no longer exists.
- An ingest capture feeds the ingest script, which now reads from `pw-raw`.

Every promoted record follows the `pwr-research` rules: it is verified when
Josh verifies a citation for it, or when it is found in one primary or two
secondary sources, and when sources disagree both versions are kept.

## Where things run

| Piece | Runs on | Reaches |
|---|---|---|
| Raw and curated buckets | Silo, Frontera | `http://silo:9000` on the box, `https://s3.frontera.xmag.us` from the Mac |
| Indexer | a worker service in the Researcher stack on Frontera | Silo by service name, the database as `pwr-db` |
| Conversion and cuts | Render on Frontera | Silo |
| Review page and player | the Researcher app on Frontera, open to anyone who reaches `pwr.xmag.us` | the database, and web copies through short-lived Silo links |
| Promotion | a script in this repository | the database that takes writes |

## The database that takes writes

This design changes one rule in `AGENTS.md`. Today the Mac's Postgres takes
every write, and Frontera holds a copy replaced wholesale by
`pwr/move-data.sh --replace`. The catalog is written on Frontera next to Silo,
and a replace from the Mac would erase it.

Two ways through:

1. Frontera's database takes every write. The Mac's ingest scripts, the MCP
   server and the dev app connect to it over the LAN or the tailnet, and the
   Mac copy is retired. One database, no refresh, and the indexer, review page
   and promotion all work against the same rows.
2. The catalog stays on Frontera in schema `lake`, the dataset stays on the
   Mac, and `move-data.sh` restores only `public`. Promotion has to move rows
   between two databases.

## Scrubbing: claims, verification, provenance

Data enters the historical record one way: Josh highlights the passage in a
source that states it and marks it verified. Sweeper agents read new material
and propose claims, so most of the work is confirming highlights the agents
already made.

### Text to highlight

Each kept file gets a text layer, stored as a `lake.derivatives` row in
`pw-curated`: OCR text per page for a magazine PDF, a timestamped transcript
for a video, the extracted Markdown for a captured web page. A highlight is a
character range in that text, or a time range for something seen on video.

### Tables

`research_sources` gains `class`: `primary` or `secondary`.

```
citations
  id, source_id, object_id, derivative_id   -- the source and the file read
  locator jsonb    -- { page, start, end } | { start, end } | { t_start_s, t_end_s }
  quote            -- the highlighted text; null for a video range
  says jsonb       -- the statement: { kind: "reign", title, champion, won_on, ... }
  status           -- unverified | verified | dismissed
  proposed_by      -- the agent's name; null when Josh made the highlight
  target_table, target_id   -- the dataset row, set on verify
  disagrees        -- true when kept as a dissenting version of the row
  verified_by, verified_at
```

A citation is a claim until Josh verifies it. `dismissed` takes a wrong
proposal out of the queue.

### The scrubbing page

`/lake/scrub` lists files with unverified claims, by source and by count.

`/lake/scrub/<object-id>` has two panes:

- Left: the source. A magazine page image with its OCR text selectable over
  it, a transcript beside its video player (clicking a line seeks the video),
  or a captured web page. Unverified claims show highlighted in one color,
  verified ones in another.
- Right: the claims on this file. Selecting text, or clicking a highlight,
  opens a form: the kind of statement (reign, run, match, name, event), its
  fields filled from the agent's proposal or typed, and the dataset record it
  is about, found by search or created.

**Verified** writes the statement to its dataset row, creating the row if
needed, and links the citation to it. When the row already holds a different
value, the form shows both, and Josh either updates the row or keeps it and
records the citation as a disagreeing version, as the `pwr-research` standard
requires. **Dismiss** removes a proposal. Leaving a claim alone keeps it
unverified.

### Provenance chain

Every value on a record page links to its citations. Each citation shows the
quote, the source and its class, who verified it and when, and opens the
scrubbing page at the highlight. From there the chain runs to the
`lake.objects` row: the Silo key, the hash, the original URL and the capture
date. A row with neither a verified citation nor agreeing citations from one
primary or two secondary sources shows as unverified; that covers every row in
the dataset today.

### Sweeper agents

A sweeper is a job that reads text layers not yet swept and writes
`unverified` citations: the range, the quote and the statement. It never
writes a dataset row. The quote must occur at that range in the text, or the
proposal is discarded, so every highlight points at real words. A sweeper is
an LLM prompt per kind of statement, run by the `pwr-lake` worker after each
new text layer. The existing ingest scripts become sweepers for the sources
they parse.

Josh chose option 1 on 2026-11-29: Frontera's database takes every write.

## Order of work

Each item is its own task under WBK-291, started only after this design is
approved.

1. Move every write to Frontera's database: the ingest scripts, the MCP
   server and the dev app connect to it, `move-data.sh --replace` is retired,
   and `AGENTS.md` and the `pwr-research` skill change to match.
2. Buckets `pw-raw` and `pw-curated`, Silo user `pw-lake`.
3. Copy the existing captures into `pw-raw` with `rclone copy` and
   `rclone check`: Silo `pw-datalake/downloads`, `unprocessed`, the
   WRESTLING_ARCHIVE Drive, the magazine PDFs. The originals stay where they
   are. The Friday Night Fury masters and episode files stay out.
4. MeTube writes to `pw-raw/youtube/`.
5. Catalog tables and the indexer.
6. Review page at `/lake`.
7. Render profile and prefix; web copies for kept videos.
8. `videos` and `video_appearances` tables, promotion script, player.
9. Text layers: OCR for magazine PDFs, transcripts for kept videos.
10. `citations`, `research_sources.class`, and the scrubbing page, starting
    with magazine pages.
11. Provenance on record pages.
12. The first sweeper, on magazine OCR; the ingest scripts as sweepers after.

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
