/**
 * pwr-research MCP — Code Mode API surface.
 *
 * Inside `execute_code` your script is wrapped as `(async (pwr, console) => { ... })`.
 * Every method on `pwr` is RPC-marshalled back to the host. The body of your script
 * may use top-level `await`, `return`, and `console.log`. The default return value
 * shape is `{ returnValue, stdout, stderr, rpcCalls, durationMs, rolledBack }`.
 *
 * Pass `dryRun: true` on execute_code to wrap every DB write in a transaction that
 * is rolled back at the end — useful for previewing a merge before committing.
 */

export type StateLawKind = "law" | "rule" | "city" | "bill" | "case" | "opinion";
export type StateLawStatus = "verified" | "verified_in_part" | "unverified";
export type StateLawNoteSection =
  | "overview"
  | "regulators"
  | "laws"
  | "rules"
  | "city"
  | "bills"
  | "cases"
  | "open_question"
  | "sources";

/** What date_from and date_to are: the day the show aired, the survey period, a month, or
 *  the issue date when no survey date is printed. */
export type TvRatingDateBasis = "broadcast" | "survey" | "month" | "published";
export type TvRatingStatus = "verified" | "verified_in_part" | "unverified";

export type TvRatingInput = {
  /** City and two-letter state. The town is added to `markets` when missing. */
  market: string;
  state: string;
  /** The market as printed, when it names more than the city ("Dallas-Fort Worth"). */
  market_label?: string | null;
  station: string;
  program: string;
  /** ISO dates, YYYY-MM-DD. date_to defaults to date_from. */
  date_from: string;
  date_to?: string | null;
  date_basis: TvRatingDateBasis;
  day?: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun" | null;
  /** 24-hour local time, HH:MM. */
  start_time?: string | null;
  end_time?: string | null;
  rating: number;
  /** Printed figures only. */
  share?: number | null;
  sets_in_use?: number | null;
  /** Figures worked out from the rival show's rating and share. */
  share_calculated?: number | null;
  sets_in_use_calculated?: number | null;
  homes?: number | null;
  rating_service: string;
  rival_program?: string | null;
  rival_station?: string | null;
  rival_rating?: number | null;
  rival_share?: number | null;
  source_name: string;
  source_url?: string | null;
  source_page?: string | null;
  /** The page scan's key in the pw-raw bucket. */
  scan_key?: string | null;
  status: TvRatingStatus;
  status_note?: string | null;
  notes?: string | null;
};

export type TvRatingRow = TvRatingInput & { id: number; market_id: number };

export type StateLawInput = {
  state: string;
  kind: StateLawKind;
  /** The entry's name and, with state and kind, its key: "1933: State Athletic Commission act". */
  heading: string;
  short_name?: string | null;
  year_label?: string | null;
  year_from?: number | null;
  year_to?: number | null;
  citation?: string | null;
  title_text?: string | null;
  effective_text?: string | null;
  provisions?: string | null;
  source_text?: string | null;
  status?: StateLawStatus | null;
  /** The status as researched, when it carries a limit ("verified for the words quoted"). */
  status_note?: string | null;
  disagreement?: string | null;
  repeal_text?: string | null;
  body?: string | null;
};

export type StateLawRow = StateLawInput & {
  id: number;
  state_name: string;
  state_slug: string;
  position: number;
};

export type StateCoverageRow = {
  state: string;
  name: string;
  slug: string;
  title: string | null;
  first_year: number | null;
  last_year: number | null;
  researched_on: string | null;
  law_count: number;
  verified_count: number;
  regulator_count: number;
  source_count: number;
};

export type WrestlerRow = {
  id: number;
  primary_ring_name: string;
};

export type WrestlerInput = {
  primary_ring_name: string;
  legal_name: string | null;
  other_ring_names: string | null;
  born_date: string | null;
  died_date: string | null;
  living: boolean | null;
  debut_year: number | null;
  retired_year: number | null;
  primary_role: string | null;
  hometown_billed: string | null;
  hometown_real: string | null;
  finisher: string | null;
  style: string | null;
  socials: string | null;
  convention_status: string | null;
  last_known_appearance: string | null;
  footage_notes: string | null;
  midcard_files_status: string;
  midcard_files_priority: number | null;
  why_they_mattered: string | null;
  notes: string | null;
  height_inches: number | null;
  weight_lbs: number | null;
  bio: string | null;
  /** When promoting a pending row, set this to the pending_wrestlers.id; the host
   *  will repoint ranking_entries automatically. */
  fromPending: number | null;
};

export type WrestlerPatch = Partial<Omit<WrestlerInput, "fromPending" | "midcard_files_status">>;

export type MergeWrestlersResult = {
  survivorId: number;
  duplicateId: number;
  fieldsFilled: number;
  repointed: { table: string; rows: number }[];
  duplicateDeleted: boolean;
};

export type DuplicateCandidate = {
  id: number;
  primary_ring_name: string;
  /** Indel-ratio WRatio approximation, 0-100. */
  score: number;
};

export type BookInput = {
  title: string;
  subtitle: string | null;
  category_code: string;
  publisher: string | null;
  year_published: number | null;
  isbn10: string | null;
  isbn13: string | null;
  pages: number | null;
  format: string | null;
  language: string;
  country: string | null;
  subject_wrestler: string | null;
  era: string | null;
  territory_or_promotion: string | null;
  synopsis: string | null;
  source_url: string | null;
  confidence: "low" | "low_searched" | "medium" | "medium_search" | "high";
  authorNames: string[];
  authorsAreWrestlers: boolean;
};

export type MergeBooksResult = {
  targetId: number;
  duplicateId: number;
  authorsCopied: number;
  fieldsFilled: number;
};

export type TerritoryInput = {
  name: string;
  short_name: string | null;
  region: string | null;
  nwa_member: boolean;
  headquarters_city: string | null;
  headquarters_state: string | null;
  year_founded: number | null;
  year_closed: number | null;
  promoter_lineage: string | null;
  notes: string | null;
};

export type TerritoryUpsertInput = {
  cagematch_id: string;
  name: string;
  country: string | null;
  headquarters_city: string | null;
  headquarters_state: string | null;
  year_founded: number | null;
  year_closed: number | null;
  notes: string | null;
};

export type TerritoryUpsertResult = {
  status: "inserted" | "matched" | "skipped";
  id: number;
};

export type PendingWrestlerRow = {
  id: number;
  printed_name: string;
  normalized_name: string;
  profightdb_id: number | null;
  occurrence_count: number;
  resolved_wrestler_id: number | null;
};

export type ResolveResult = {
  pendingId: number;
  wrestlerId: number;
  rankingEntriesBackfilled: number;
};

export interface PwrApi {
  wrestlers: {
    findByRingName(name: string): Promise<WrestlerRow | null>;
    add(input: WrestlerInput): Promise<{ id: number; rankingEntriesBackfilled: number }>;
    patchFillBlanks(id: number, patch: WrestlerPatch): Promise<number>;
    mergeInto(survivorId: number, duplicateId: number): Promise<MergeWrestlersResult>;
    findDuplicateCandidates(
      id: number,
      opts?: { threshold?: number; limit?: number },
    ): Promise<DuplicateCandidate[]>;
  };
  books: {
    add(input: BookInput): Promise<number>;
    findByTitleYear(
      title: string,
      year: number | null,
    ): Promise<{ id: number; title: string; year_published: number | null } | null>;
    merge(targetId: number, duplicateId: number): Promise<MergeBooksResult>;
  };
  territories: {
    add(input: TerritoryInput): Promise<number>;
    upsertByCagematch(input: TerritoryUpsertInput): Promise<TerritoryUpsertResult>;
  };
  /**
   * State laws on pro wrestling. `state` is the two-letter postal code. Text
   * fields take plain text, one paragraph or bullet a line (start a bullet line
   * with "• "), with no Markdown.
   */
  laws: {
    /** Every researched state with its entry, regulator and source counts. */
    states(): Promise<StateCoverageRow[]>;
    /** Entries across states, oldest first. `q` searches name, citation and text. */
    find(filters?: {
      state?: string;
      kind?: StateLawKind;
      status?: StateLawStatus;
      yearFrom?: number;
      yearTo?: number;
      q?: string;
    }): Promise<StateLawRow[]>;
    /** One state by slug ("north-dakota"): coverage, laws, regulators, sources, notes. */
    state(slug: string): Promise<{
      coverage: StateCoverageRow;
      laws: StateLawRow[];
      regulators: unknown[];
      sources: unknown[];
      notes: unknown[];
    } | null>;
    /** Creates the state's row if missing and sets the fields given. */
    setCoverage(input: {
      state: string;
      title?: string | null;
      first_year?: number | null;
      last_year?: number | null;
      researched_on?: string | null;
    }): Promise<string>;
    /** Adds an entry, or replaces the one with the same state, kind and heading.
     *  A field left out is stored as null, so send the whole entry. */
    upsert(input: StateLawInput): Promise<{ id: number; created: boolean }>;
    addRegulator(input: {
      state: string;
      body: string;
      years_text?: string | null;
      from_year?: number | null;
      to_year?: number | null;
      parent_agency?: string | null;
      reach?: string | null;
      source_text?: string | null;
    }): Promise<number>;
    addSource(input: {
      state: string;
      ref: string;
      description?: string | null;
      source_class?: string | null;
      read_on?: string | null;
      group_label?: string | null;
    }): Promise<number>;
    addNote(input: {
      state: string;
      section: StateLawNoteSection;
      heading?: string | null;
      body: string;
    }): Promise<number>;
  };
  /** Published local TV ratings for wrestling shows, one row per rating. */
  tvRatings: {
    /** Ratings, oldest first. `market` matches the city or the printed market. */
    find(filters?: {
      market?: string;
      state?: string;
      station?: string;
      status?: TvRatingStatus;
      yearFrom?: number;
      yearTo?: number;
      q?: string;
    }): Promise<TvRatingRow[]>;
    /** Adds a rating, or replaces the one with the same market, station, date_from, day,
     *  start_time, program and rating_service. A field left out is stored as null, so send
     *  the whole row. */
    upsert(input: TvRatingInput): Promise<{ id: number; created: boolean }>;
  };
  pendingWrestlers: {
    list(opts?: { resolved?: boolean; limit?: number }): Promise<PendingWrestlerRow[]>;
    resolveTo(pendingId: number, wrestlerId: number): Promise<ResolveResult>;
    promote(pendingId: number): Promise<{
      pendingId: number;
      wrestlerId: number;
      rankingEntriesBackfilled: number;
    }>;
  };
  dedup: {
    /** NFKD-fold + lowercase + strip ["'`.,!?] + collapse whitespace. */
    normalizeName(s: string): Promise<string>;
    /** Indel-ratio-based WRatio approximation. 100 = identical (after normalization). */
    fuzzy(a: string, b: string): Promise<number>;
  };
  audit: {
    /** Without `table`: returns recent mcp_audit_log rows. With a whitelisted
     *  `table`: returns recent rows from that table. */
    recent(opts?: { table?: string; limit?: number }): Promise<unknown[]>;
  };
}
