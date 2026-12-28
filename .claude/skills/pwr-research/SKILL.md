---
name: pwr-research
description: Research, verify and enter real pro wrestling history in the ProWrestling Researcher dataset (Postgres `wrestling_bibliography`, the app at pwr.xmag.us, the pwr-research MCP server). Load before adding, correcting, merging or sourcing any record (wrestler, territory, town, title, reign, faction, book, periodical, ranking), before running an ingest script, and before answering a question from the dataset where accuracy matters, such as whether a proposed GWA name collides with a real wrestler, faction or title.
---

# ProWrestling Researcher: research and data entry

## What the dataset is for

The dataset collects verified, historically accurate pro wrestling history.
It has two uses:

1. Josh's own reference for the GWA, his fictional wrestling universe: period
   background, inspiration, and checking that a proposed name, faction or title
   does not duplicate a real one.
2. Sale to other historians, for their own research.

The second use sets the bar. A record a buyer cannot trace to a source is a
defect in the product, however plausible it reads.

The data is bibliography-heavy today. The goal is the full spread of history:
territories, towns, venues, wrestlers, events, cards and matches.

## Standard

Josh's rules, 2026-11-29:

- The standard applies to every record in the dataset, whether or not it goes
  into a release for sale.
- A record is verified when it is found in one primary source or in two
  secondary sources. Until then it is unverified.
- Rows seeded from model knowledge are unverified.
- When sources disagree, keep both versions, each with its own source. Do not
  pick one.
- A video of a match can count as a primary source for what it shows, judged
  per video.

Kaneo WBK-1 records the rest of the standard for the canonical dataset,
decided 2026-09-05:

1. Every record carries a source (newspaper, program, Observer, arena ledger)
   with its date and page, and the scan where one exists.
2. One stable identity per person and per title across every ring name, with
   aliases as data.
3. Coverage stated per territory per year: complete, partial, unstarted.
4. A corrections log and versioned releases.
5. Machine-readable and downloadable.

Extraction may be automated; verification is human and logged.

The schema does not meet this standard yet. Record what the current columns
allow, and leave the gap visible instead of filling a field with a guess.

## Where the data is

- One database, `pwr-db` on Frontera, holds the dataset. Everything reads
  and writes it.
- The app: `https://pwr.xmag.us` from the house or the tailnet,
  `http://pwr:3000` from containers on Frontera.
- JSON reads on the app: `GET /api/wrestlers?ring_name=<exact name>`,
  `/api/territories`, `/api/books`. There is no fuzzy-match, faction or title
  route yet.
- The `pwr-research` MCP server: `https://pwr.xmag.us/mcp`, or
  `http://pwr-mcp:8080/mcp` from containers on Frontera, with a bearer token.
  It offers `list_api`, `execute_code` and `query_sql_readonly`. Call
  `list_api` once per session before writing code against it.

## What exists

Counts from 2026-11-28.

| Entity | Tables | Rows |
|---|---|---|
| Books and authors | `books`, `authors`, `book_authors`, `categories` | 657 books |
| Periodicals | `periodicals`, `periodical_issues`, `issue_cover_subjects` | 62 titles, 1,606 issues |
| Ranking lists (PWI and others) | `ranking_lists`, `ranking_entries` | 2,114 lists, 21,081 entries |
| Wrestlers | `wrestlers` (other ring names as free text), `pending_wrestlers` | 348 curated, 920 pending |
| Territories | `territories`, `territory_eras` | 403 territories, 34 eras |
| Towns a territory ran | `markets`, `territory_market_runs` | 145 towns, 234 runs |
| Wrestler runs in a territory | `wrestler_territory_runs` | 372 |
| Factions and tag teams | `factions`, `faction_members` | 412 |
| Championships | `titles`, `title_aliases`, `reigns`, `reign_participants` | 2 titles (WWA), 131 reigns |
| Sources | `research_sources`, `wrestler_book_citations` | 35 sources, 0 citations |
| State laws on pro wrestling | `state_law_coverage`, `state_laws`, `state_regulators`, `state_law_sources`, `state_law_notes` | 50 states, 1,417 entries (2026-12-23) |
| Local TV ratings for wrestling | `tv_ratings` | 144 ratings, 1949 to 1963, 35 markets (2026-12-27) |
| Substack history newsletters | `substack_publications`, `substack_posts`, `substack_post_sources` | 695 posts |

## What is missing

These entities have no table yet. Do not store them in `notes` columns as a
stand-in; raise the need on Kaneo WBK-1 instead.

- **Venues**: arenas, armories, fairgrounds. `markets` holds a town, with no
  building.
- **Events**: a dated show in a venue for a promotion.
- **Cards and matches**: who wrestled whom, in what order, on what show.
- **Results**: winners, finishes, times.
- **Attendance and gates.**
- **Wrestler aliases as rows**: `wrestlers.other_ring_names` is one text
  field.
- **Coverage state** per territory per year.
- **A corrections log.**

## How sources and confidence are recorded today

- Most tables carry a `source_url` text column. `territory_eras` and
  `territory_market_runs` carry `source_id`, a reference to
  `research_sources` (one row per URL, with what it is and when it was
  consulted). Substack posts link their cited URLs through the same table.
- `wrestler_book_citations` ties a wrestler to a book with a page and an
  excerpt.
- `confidence` (enum `confidence_level`) is on books, periodicals, issues,
  factions, territory eras and market runs: `low`, `low_searched`, `medium`,
  `medium_search`, `high`. The enrichment scripts set `low_searched` when a
  catalog search found nothing; `enrich_chunk.py --retry-failed` retries
  those. The column defaults to `medium` when a writer sets nothing, so a
  `medium` row says little about how it was checked.
- `reigns` carry `start_date_precision` and `end_date_precision` because many
  dates are known only to the month or year.
- `bibliography/seed_wrestlers.py` and `bibliography/seed_canonical.py` seeded
  rows from model knowledge, with uncertain facts marked `[VERIFY]` in
  `notes`. Those rows have no source behind them and are unverified.
- No table has a verified or unverified field yet, and no source is marked
  primary or secondary. Until the schema has both, the sources attached to a
  record are the only evidence of its state; say which kind each source is in
  its `research_sources.description` or the row's `notes`.

## Source terms

- **ProFightDB**: reuse with a link back. Every row from it carries the
  specific ProFightDB page in `source_url`.
- **Cagematch**: a source for the dataset (Josh, 2026-11-29), with more
  sources needed alongside it. Rows carry `cagematch_id`, from which
  `cagematch_url` is built.
- **Newspaper archives**: under their licences. Chronicling America is public
  domain.
- **Al Getz's almanacs**: only by agreement.

## Adding a record

1. Search before writing. For a wrestler: `wrestlers.findByRingName`, then
   `wrestlers.findDuplicateCandidates` and `dedup.fuzzy` through
   `execute_code`, and `pending_wrestlers` for names already seen in ranking
   lists. For a book: `books.findByTitleYear`. Duplicates are cheaper to avoid
   than to merge.
2. Carry the source with the record: `source_url`, or a `research_sources` row
   and its `source_id` where the table has one. A record whose source cannot
   be stated waits until it can.
3. Set `confidence` on purpose; do not leave the default.
4. Run an `execute_code` write with `dryRun: true` first and read the result,
   then run it for real. Each run is in `mcp_audit_log`.
5. Prefer filling blanks to overwriting curated values:
   `wrestlers.patchFillBlanks` leaves populated fields alone.
6. Names from a list that match no curated wrestler go to `pending_wrestlers`
   (`resolveTo` an existing wrestler, or `promote` to a new one), so the
   curated table does not fill with stubs.

A bulk import needs Josh's sign-off before it runs. The WWA Indianapolis
roster import was rolled back (`bibliography/rollback_wwa_ingestion.py`)
because it added every wrestler seen on a show; the replacement
(`seed_wwa_indy_curated.py`) took only the promotion's curated all-time roster
and left the rest for explicit sign-off.

## State laws

State wrestling law lives in the database and shows on the site under Laws.
Research a state by writing rows through the `laws` namespace of the MCP
server (`list_api` gives the signatures). Do not write a Markdown file for a
state; the 17 files in `research/state_laws/` are the record of the first
load and take no new work.

- One `laws.upsert` per act, commission rule, city ordinance, failed bill,
  court case or attorney general opinion. `state`, `kind` and `heading` are
  the key, and an upsert replaces the whole entry, so send every field.
- `heading` for an act is `<year>: <short name>`, with `year_from` set, and
  `year_to` where the entry covers a span.
- `status` is `verified`, `verified_in_part` or `unverified`, by the Standard
  above. A status with a limit goes in `status_note` in words: "verified for
  the words quoted; the session law was not read".
- `source_text` names the page read and its class (primary or secondary).
  Every source read or looked for also gets a `laws.addSource` row.
- A body with power over wrestling is one `laws.addRegulator` row per name
  per span. Open questions and overview remarks are `laws.addNote` rows.
- Text fields take plain text, one paragraph or bullet a line, a bullet line
  starting with "• ". No Markdown marks.
- `laws.setCoverage` records the years covered and the research date.

## TV ratings

`tv_ratings` holds one row per published local rating, linked to `markets`.
Read and add rows through the `tvRatings` namespace of the MCP server.

- `share` and `sets_in_use` take printed figures. A figure worked out from the
  rival show goes in `share_calculated` or `sets_in_use_calculated`.
- `date_basis` says whether the dates are the broadcast, the survey period, a
  month or the issue date.
- A rating-service report, or a trade paper chart that reprints one, is
  `verified` once the row is compared with the page image. A figure from a
  station advertisement stays `unverified` until the report is seen.
- Page scans go in the `pw-raw` bucket under `scrape/tv-ratings/<date>/`, and
  `scan_key` holds the key.

## Merging

`wrestlers.mergeInto(survivorId, duplicateId)` fills the survivor's blank
fields from the duplicate, repoints references and deletes the duplicate;
`books.merge(targetId, duplicateId)` does the same for books. Preview with
`dryRun: true`. In the web app, book merges are on `/books` and pending
wrestlers are resolved at `/pending/<id>`.
