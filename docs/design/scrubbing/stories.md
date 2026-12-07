# Scrubbing: stories

Kaneo WBK-374. Scope: the section "Scrubbing: claims, verification,
provenance" of `docs/design/datalake.md` and its order-of-work items 9 to 12.
The stories run in delivery order, and Josh can use each one the day it ships.

A dataset row changes when Josh clicks Verified, and at no other time. Sweeper
agents write unverified citations and nothing else.

## Dependencies

| Task | Delivers | First needed by |
|---|---|---|
| WBK-294 | buckets `pw-raw` and `pw-curated`, Silo user `pw-lake` | story 1 |
| WBK-295 | magazine PDFs and videos copied into `pw-raw` | story 1 |
| WBK-297 | `lake.objects`, `lake.derivatives`, the indexer and its worker | story 1 |
| WBK-298 | `/lake` review page: keep decisions, primary-source judgement per video | story 10 |
| WBK-299 | web copies of kept videos | story 10 |
| WBK-300 | `videos` table and the player | story 10 |

WBK-296 (MeTube writes to `pw-raw/youtube/`) adds new videos and holds up no
story.

## 1. Verify a territory run from a magazine page

Josh selects a sentence on a magazine page, verifies it as a territory run on
an existing wrestler, and sees the citation on that wrestler's page.

Depends on: WBK-294, WBK-295, WBK-297.

- [ ] One magazine PDF that Josh picks has OCR text for each page, stored in
  `pw-curated` with a `lake.derivatives` row. Proof: integration test runs
  OCR on a two-page fixture PDF and finds one derivative with text for both
  pages.
- [ ] Table `citations` and column `research_sources.class` (`primary` or
  `secondary`) exist by a committed migration. Proof: integration test
  against Testcontainers; `pwr-migrate` applies it on deploy.
- [ ] Signed in, Josh opens `/lake/scrub/<object-id>` for that PDF and sees
  the page image with its OCR text selectable over it, and moves between
  pages. Proof: Josh, on the page.
- [ ] Selecting text opens a form in the right pane with kind `run` and the
  fields of `wrestler_territory_runs`: wrestler, territory, start and end
  year and month, role, ring name during the run. Josh finds the wrestler
  and the run by search. Proof: Josh, on the page.
- [ ] Verified, on a run whose fields are blank or equal to the statement,
  fills the blank fields and writes a `citations` row with `status`
  `verified`, the page and character range, the quote, `target_table`,
  `target_id`, `verified_by` and `verified_at`. Proof: integration test.
- [ ] The stored quote equals the OCR text at the stored range. Proof:
  integration test.
- [ ] The citation's source is a `research_sources` row for the magazine
  issue with `class` set. Proof: integration test.
- [ ] Verified is refused when a statement field differs from a filled field
  on the row; story 4 covers that case. Proof: integration test.
- [ ] Verified without a session returns 401 and writes nothing. Proof:
  integration test.
- [ ] Reopened, the page draws the verified highlight in the verified color.
  Proof: Josh, on the page.
- [ ] On `/wrestler/<id>`, the run row links to its citation, which lists the
  quote, the source and its class, who verified it and when. Proof: Josh, on
  the wrestler page.

## 2. OCR text for every magazine PDF

Any magazine in the lake opens on the scrubbing page with text to select.

Depends on: story 1.

- [ ] Each magazine PDF in `lake.objects` without a duplicate mark has an OCR
  text layer. Proof: a count query in the PR, PDFs without a duplicate mark
  against PDFs with an OCR derivative, with equal counts.
- [ ] A PDF that reaches `pw-raw` later gets its OCR layer after the indexer
  catalogs it, with no manual step. Proof: integration test.
- [ ] A rerun skips PDFs that already have a layer. Proof: integration test.
- [ ] PDFs from three different periodicals open at `/lake/scrub/<object-id>`
  with selectable text. Proof: Josh, on the three pages.

## 3. Verify a run the dataset lacks

When a magazine names a run with no row yet, Josh creates it from the same
form.

Depends on: story 1.

- [ ] When search finds no matching run, Verified creates the
  `wrestler_territory_runs` row from the statement and links the citation to
  it. Proof: integration test.
- [ ] When the wrestler or the territory has no row, Josh creates it from the
  form before verifying. Proof: integration test.
- [ ] The new run appears on `/wrestler/<id>` and `/territory/<id>`, with its
  citation link on the wrestler page. Proof: Josh, on both pages.

## 4. Keep both versions when sources disagree

When a source contradicts a value already on a row, Josh sees both values and
decides which way the row goes.

Depends on: story 1.

- [ ] When a statement field differs from the row's value, the form lists both
  values side by side before Verified. Proof: Josh, on the scrubbing page.
- [ ] Choosing update writes the statement's value to the row and links the
  citation to it. Proof: integration test.
- [ ] Choosing keep leaves the row as it was and records the citation as
  `verified` with `disagrees` true. Proof: integration test.
- [ ] On the record page, a disagreeing citation is listed with the value it
  states, beside the row's value, marked as disagreeing. Proof: Josh, on
  `/wrestler/<id>`.

## 5. Verify a wrestler's names

Josh verifies a legal name or a ring name from a magazine page onto a
wrestler.

Depends on: stories 1 and 4.

- [ ] The form offers kind `name`, with the wrestler, the name, and whether it
  is a legal name or a ring name. Proof: Josh, on the scrubbing page.
- [ ] A verified legal name fills `legal_name`, or goes through story 4 when
  the wrestler already has a different one. Proof: integration test.
- [ ] A verified ring name the wrestler lacks is added to `other_ring_names`;
  one already present is linked without a change. Proof: integration test.
- [ ] On `/wrestler/<id>`, the legal name and each cited ring name link to
  their citations. Proof: Josh, on the wrestler page.

## 6. Verify a title reign

Josh verifies a championship change from a magazine page onto the `reigns`
table.

Depends on: stories 3 and 4.

- [ ] The form offers kind `reign`, with the title, one champion or the
  members of a tag team, the date won with its precision, the city and
  state, and the reign number. Proof: Josh, on the scrubbing page.
- [ ] Verified writes to an existing reign found by search, or creates the
  reign with its `reign_participants` rows, and links the citation. Proof:
  integration test, single and tag reigns.
- [ ] A won date known to the month or the year is stored with that
  precision. Proof: integration test.
- [ ] On the scrubbing page, each verified reign claim lists the title,
  champion and date it was linked to. Proof: Josh, on the page.

## 7. Provenance on record pages

From any cited value on a wrestler or territory page, Josh follows the chain
back to the file in Silo.

Depends on: stories 3, 5 and 6.

- [ ] On `/wrestler/<id>` and `/territory/<id>`, each value with a verified
  citation (names, runs) links to its citations. Proof: Josh, on both pages.
- [ ] Each citation lists the quote, the source and its class, who verified
  it and when, and opens `/lake/scrub/<object-id>` at the highlight, on its
  page and scrolled into view. Proof: Josh, from a wrestler page.
- [ ] The scrubbing page lists the file's `lake.objects` facts: Silo key,
  SHA-256, original URL and capture date. Proof: Josh, on the page.
- [ ] Each wrestler and each run on these pages carries a verified or
  unverified label. Verified means a verified citation from one primary
  source or from two different secondary sources. Proof: integration test of
  the rule.
- [ ] Two citations from the same secondary source count as one. Proof:
  integration test.
- [ ] A wrestler with no citations shows as unverified, which holds for every
  wrestler in the dataset today. Proof: Josh, on any wrestler page before
  scrubbing it.

## 8. Agent proposals for runs, confirmed or dismissed

A sweeper proposes runs from magazine OCR, and Josh works through them from a
queue: confirm the right ones, dismiss the wrong ones.

Depends on: stories 2, 3 and 4.

- [ ] After an OCR layer is stored, the `pwr-lake` worker runs the `run`
  sweeper prompt over it and writes `unverified` citations with the range,
  the quote, the statement and `proposed_by` set to the sweeper's name.
  Proof: integration test with a stubbed model response.
- [ ] A proposal whose quote does not occur at its range is discarded with no
  row written. Proof: integration test.
- [ ] A sweep leaves the dataset tables unchanged. Proof: integration test
  compares row counts before and after.
- [ ] A layer already swept by a prompt is not swept again by it, and the
  layers from story 2 are swept. Proof: integration test; a count query in
  the PR.
- [ ] `/lake/scrub` lists the files with unverified claims, grouped by source,
  with a count per file. Proof: Josh, on the page.
- [ ] On `/lake/scrub/<object-id>`, unverified claims are drawn in one color
  and verified claims in another; clicking an unverified claim opens the form
  filled from the proposal. Proof: Josh, on the page.
- [ ] Verified on a proposal follows stories 1, 3 and 4, sets `verified_by` to
  Josh and keeps `proposed_by`. Proof: integration test.
- [ ] Dismiss sets `status` to `dismissed`; the claim leaves the page and the
  file's count in the queue drops by one. Proof: integration test; Josh, on
  both pages.
- [ ] A dismissed citation counts toward no row's verified label. Proof:
  integration test.

## 9. Agent proposals for names and reigns

Sweepers propose names and reigns on magazine pages alongside runs.

Depends on: stories 5, 6 and 8.

- [ ] One sweeper prompt each for `name` and `reign` runs over OCR layers it
  has not swept. Proof: integration test with stubbed model responses.
- [ ] Their proposals appear in the queue and on the scrubbing page, with
  their kind. Proof: Josh, on both pages.
- [ ] The quote-at-range rule and the no-dataset-write rule of story 8 hold
  for both. Proof: integration test.

## 10. Verify from a video

Josh watches a kept video beside its transcript and verifies what is said or
seen in it.

Depends on: WBK-298, WBK-299, WBK-300, story 8.

- [ ] Each video marked keep on `/lake` has a timestamped transcript stored as
  a `lake.derivatives` row. Proof: integration test on a short fixture clip;
  a count query in the PR against kept videos.
- [ ] `/lake/scrub/<object-id>` for a video has the player with the
  transcript beside it; clicking a transcript line seeks the video to that
  line. Proof: Josh, on the page.
- [ ] Selecting transcript text makes a claim with a character range and
  quote, as on a magazine page. Proof: integration test.
- [ ] Marking a start and an end time on the player makes a claim with
  `{ t_start_s, t_end_s }` and a null quote, for something seen on screen.
  Proof: integration test; Josh, on the page.
- [ ] A citation on a video judged a primary source in the `/lake` review
  carries class `primary`. Proof: integration test.
- [ ] The sweepers run on each new transcript, and their proposals appear on
  it. Proof: integration test.
- [ ] A video citation opened from a record page plays from its start time.
  Proof: Josh, from a wrestler page.

## 11. Verify from a captured web page

Josh verifies claims from a saved web page with the same form.

Depends on: WBK-297 (a page captured under `pw-raw/web/` and cataloged),
story 8.

- [ ] A captured page's extracted Markdown is registered as its text layer
  with a `lake.derivatives` row. Proof: integration test.
- [ ] `/lake/scrub/<object-id>` for the page has its text selectable, with
  claims in the two colors. Proof: Josh, on the page.
- [ ] Verify, Dismiss and the sweepers behave as on a magazine page. Proof:
  integration test.
- [ ] The provenance chain for a web citation lists the page URL and the
  capture date. Proof: Josh, from a wrestler page.

## 12. Ingest scripts as sweepers

A WWA title scrape turns into reign proposals for Josh to confirm, so a bad
scrape adds no dataset rows.

Depends on: story 9; open question 5.

- [ ] `ingest_wwa_world_title.py` and `ingest_wwa_world_tag_title.py` save
  their capture under `pw-raw/scrape/<source>/<YYYY-MM-DD>/` before parsing,
  and record which capture they read. Proof: Python test in
  `bibliography/tests/`.
- [ ] Each parsed reign becomes an `unverified` citation of kind `reign` with
  `proposed_by` set to the script's name. Proof: Python test.
- [ ] The scripts write no `reigns` or `reign_participants` rows. Proof:
  Python test compares row counts before and after.
- [ ] The proposals appear in `/lake/scrub` under the capture's source, and
  Josh verifies or dismisses them as in story 8. Proof: Josh, on the queue.

## Open questions

1. No page in the app or the design lists reigns, so a verified reign's citations have no record page to appear on.
2. Kinds `match` and `event` have no dataset tables yet (`pwr-research`, "What is missing"), so no story covers them.
3. The design calls a row with no verified citation unverified; story 7 follows the `pwr-research` rule, which keeps one secondary citation unverified too.
4. Before story 8's queue, no link leads to a magazine's scrubbing page (no issue page exists, and `/lake` lists videos), so Josh opens it by URL.
5. A scrape capture (TSV, JSON) has no text layer in the design, so story 12's citations have no text to hold a range.
