import { type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { MatchTime } from "@/lake/matches";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

export type LakeDecisionFilter = "undecided" | "keep" | "drop" | "not_wrestling";

export interface LakeFilters {
  q?: string;
  decision?: LakeDecisionFilter;
  kind?: string;
  channel?: string;
  source?: string;
  stage?: string;
  /** Include objects marked as a duplicate of another. */
  duplicates?: boolean;
  page?: number;
  perPage?: number;
}

export type LakeVideoRow = {
  id: number;
  key: string;
  source_kind: string;
  source_title: string | null;
  source_channel: string | null;
  source_url: string | null;
  source_published_at: string | null;
  source_available: boolean | null;
  filed_under: string | null;
  duration_s: number | null;
  width: number | null;
  height: number | null;
  size_bytes: number;
  thumbnail_key: string | null;
  duplicate_of: number | null;
  stage: string;
  decision: string | null;
  kind: string | null;
  /** The kind the machine guessed, when Josh has not set one. */
  guessed_kind: string | null;
  duplicates: { id: number; key: string }[];
};

export interface LakeListResult {
  rows: LakeVideoRow[];
  total: number;
  page: number;
  perPage: number;
  pages: number;
  counts: { undecided: number; keep: number; drop: number; not_wrestling: number };
  channels: string[];
}

// lr: Josh's newest decision. mg: the machine's guess (a row with no decision).
const LATEST = sql`
  LEFT JOIN LATERAL (
    SELECT r.id, r.decision, r.kind, r.notes, r.guessed, r.territory_id, r.decided_at
      FROM lake.reviews r
     WHERE r.object_id = o.id AND r.decision IS NOT NULL
     ORDER BY r.decided_at DESC, r.id DESC
     LIMIT 1
  ) lr ON true
  LEFT JOIN LATERAL (
    SELECT r.kind, r.guessed
      FROM lake.reviews r
     WHERE r.object_id = o.id AND r.decision IS NULL
     ORDER BY r.id DESC
     LIMIT 1
  ) mg ON true`;

function where(filters: LakeFilters, withDecision: boolean): SQL {
  const parts: SQL[] = [sql`o.content_type LIKE 'video/%'`];
  if (!filters.duplicates) parts.push(sql`o.duplicate_of IS NULL`);
  if (filters.q) {
    const like = `%${filters.q}%`;
    parts.push(
      sql`(o.source_title ILIKE ${like} OR o.key ILIKE ${like} OR o.source_channel ILIKE ${like})`,
    );
  }
  if (filters.channel) parts.push(sql`o.source_channel = ${filters.channel}`);
  if (filters.source) parts.push(sql`o.source_kind = ${filters.source}`);
  if (filters.stage) parts.push(sql`o.stage = ${filters.stage}`);
  if (filters.kind) parts.push(sql`COALESCE(lr.kind, mg.kind) = ${filters.kind}`);
  if (withDecision && filters.decision) {
    parts.push(
      filters.decision === "undecided"
        ? sql`lr.decision IS NULL`
        : sql`lr.decision = ${filters.decision}`,
    );
  }
  return sql.join(parts, sql` AND `);
}

export async function listLakeVideos(db: Db, filters: LakeFilters): Promise<LakeListResult> {
  const perPage = filters.perPage ?? 50;
  const page = Math.max(1, filters.page ?? 1);

  const [{ total }] = await db.execute<{ total: number }>(sql`
    SELECT count(*)::int AS total FROM lake.objects o ${LATEST} WHERE ${where(filters, true)}`);

  const rows = await db.execute<LakeVideoRow>(sql`
    SELECT o.id, o.key, o.source_kind, o.source_title, o.source_channel, o.source_url,
           o.source_published_at::text AS source_published_at, o.source_available, o.filed_under,
           o.duration_s, o.width, o.height, o.size_bytes::float8 AS size_bytes, o.thumbnail_key,
           o.duplicate_of, o.stage, lr.decision, lr.kind, mg.kind AS guessed_kind,
           COALESCE((SELECT json_agg(json_build_object('id', d.id, 'key', d.key) ORDER BY d.id)
                       FROM lake.objects d WHERE d.duplicate_of = o.id), '[]'::json) AS duplicates
      FROM lake.objects o ${LATEST}
     WHERE ${where(filters, true)}
     ORDER BY lr.decided_at DESC NULLS LAST, o.id
     LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`);

  const countRows = await db.execute<{ decision: string | null; n: number }>(sql`
    SELECT lr.decision, count(*)::int AS n
      FROM lake.objects o ${LATEST}
     WHERE ${where(filters, false)}
     GROUP BY lr.decision`);
  const counts = { undecided: 0, keep: 0, drop: 0, not_wrestling: 0 };
  for (const r of countRows) {
    if (r.decision === null) counts.undecided = r.n;
    else if (r.decision in counts) counts[r.decision as keyof typeof counts] = r.n;
  }

  const channels = await db.execute<{ source_channel: string }>(sql`
    SELECT DISTINCT source_channel FROM lake.objects
     WHERE content_type LIKE 'video/%' AND source_channel IS NOT NULL
     ORDER BY source_channel`);

  return {
    rows: [...rows],
    total,
    page,
    perPage,
    pages: Math.max(1, Math.ceil(total / perPage)),
    counts,
    channels: channels.map((c) => c.source_channel),
  };
}

export interface LakeGuesses {
  promotion?: string | null;
  date?: string | null;
  wrestlers?: string[];
  matches?: MatchTime[];
}

export type LakeObjectDetail = LakeVideoRow & {
  sha256: string;
  content_type: string | null;
  video_codec: string | null;
  audio_codec: string | null;
  pages: number | null;
  captured_at: string | null;
  indexed_at: string;
  raw_meta: Record<string, unknown> | null;
  review: {
    decision: string;
    kind: string | null;
    notes: string | null;
    guessed: LakeGuesses | null;
    decided_at: string;
    /** The promotion picked from territories, when one was. */
    territory: { id: number; name: string } | null;
    /** The wrestlers picked, in order; a name no curated wrestler matched is pending. */
    wrestlers: { wrestlerId: number | null; pendingId: number | null; name: string }[];
  } | null;
  /** The machine's first-pass guess, when one was made. */
  machine: { kind: string | null; guessed: LakeGuesses | null } | null;
  derivatives: { id: number; purpose: string; bucket: string; key: string }[];
};

export async function getLakeObject(db: Db, id: number): Promise<LakeObjectDetail | null> {
  const rows = await db.execute<
    Omit<LakeObjectDetail, "review" | "machine" | "duplicates" | "derivatives"> & {
      m_kind: string | null;
      m_guessed: LakeGuesses | null;
      r_decision: string | null;
      r_kind: string | null;
      r_notes: string | null;
      r_guessed: LakeGuesses | null;
      r_decided_at: string | null;
      r_id: number | null;
      r_territory_id: number | null;
      r_territory_name: string | null;
    }
  >(sql`
    SELECT o.id, o.key, o.source_kind, o.source_title, o.source_channel, o.source_url,
           o.source_published_at::text AS source_published_at, o.source_available, o.filed_under,
           o.duration_s, o.width, o.height, o.size_bytes::float8 AS size_bytes, o.thumbnail_key,
           o.duplicate_of, o.stage, o.sha256, o.content_type, o.video_codec, o.audio_codec, o.pages,
           o.captured_at::text AS captured_at, o.indexed_at::text AS indexed_at, o.raw_meta,
           lr.decision, lr.kind, mg.kind AS guessed_kind, mg.kind AS m_kind, mg.guessed AS m_guessed,
           lr.decision AS r_decision, lr.kind AS r_kind, lr.notes AS r_notes,
           lr.guessed AS r_guessed, lr.decided_at::text AS r_decided_at,
           lr.id AS r_id, lr.territory_id AS r_territory_id, t.name AS r_territory_name
      FROM lake.objects o ${LATEST}
      LEFT JOIN territories t ON t.id = lr.territory_id
     WHERE o.id = ${id}`);
  const row = rows[0];
  if (!row) return null;

  const duplicates = await db.execute<{ id: number; key: string }>(sql`
    SELECT id, key FROM lake.objects WHERE duplicate_of = ${id} ORDER BY id`);
  const derivatives = await db.execute<{
    id: number;
    purpose: string;
    bucket: string;
    key: string;
  }>(sql`
    SELECT id, purpose, bucket, key FROM lake.derivatives WHERE object_id = ${id} ORDER BY id`);

  const {
    r_decision,
    r_kind,
    r_notes,
    r_guessed,
    r_decided_at,
    r_id,
    r_territory_id,
    r_territory_name,
    m_kind,
    m_guessed,
    ...rest
  } = row;
  const picked = r_id
    ? await db.execute<{ wrestlerId: number | null; pendingId: number | null; name: string }>(sql`
        SELECT rw.wrestler_id AS "wrestlerId", rw.pending_wrestler_id AS "pendingId",
               COALESCE(w.primary_ring_name, pw.printed_name) AS name
          FROM lake.review_wrestlers rw
          LEFT JOIN wrestlers w ON w.id = rw.wrestler_id
          LEFT JOIN pending_wrestlers pw ON pw.id = rw.pending_wrestler_id
         WHERE rw.review_id = ${r_id}
         ORDER BY rw.position`)
    : [];
  return {
    ...rest,
    review:
      r_decision && r_decided_at
        ? {
            decision: r_decision,
            kind: r_kind,
            notes: r_notes,
            guessed: r_guessed,
            decided_at: r_decided_at,
            territory:
              r_territory_id && r_territory_name
                ? { id: r_territory_id, name: r_territory_name }
                : null,
            wrestlers: picked.map((w) => ({ ...w })),
          }
        : null,
    machine: m_kind || m_guessed ? { kind: m_kind, guessed: m_guessed } : null,
    duplicates: [...duplicates],
    derivatives: [...derivatives],
  };
}

export type DeletionRow = {
  id: number;
  bucket: string;
  key: string;
  size_bytes: number;
  source_title: string | null;
  decided_at: string;
};

/** Objects whose newest decision is drop: the list Josh approves before deletion. */
export async function deletionList(db: Db): Promise<DeletionRow[]> {
  const rows = await db.execute<DeletionRow>(sql`
    SELECT o.id, o.bucket, o.key, o.size_bytes::float8 AS size_bytes, o.source_title,
           lr.decided_at::text AS decided_at
      FROM lake.objects o ${LATEST}
     WHERE lr.decision = 'drop'
     ORDER BY o.key`);
  return [...rows];
}
