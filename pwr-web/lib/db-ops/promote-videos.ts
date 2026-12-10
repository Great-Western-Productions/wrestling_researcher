// Promotion of kept lake videos into the dataset (docs/design/datalake.md,
// stage 4; Kaneo WBK-300). Run by hand through scripts/promote-videos.ts,
// never on a schedule.
//
// The facts come only from Josh's newest review (lake.reviews with a
// decision); the machine guess is never promoted. A review saved with the
// pickers (WBK-377) names its territory and wrestlers by id, and a pending
// wrestler counts once it is resolved to a curated one. An older review holds
// names only; those are matched against the curated tables and never
// invented: a wrestler name that matches no curated wrestler goes to
// pending_wrestlers, one that matches several is reported and left off, and a
// promotion that matches no territory is left blank. Every write is logged in
// lake.promotions.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { normalizeName } from "@/lib/dedup";
import { loadTerritoryIndex, loadWrestlerIndex, type NameIndex } from "@/lib/queries/lake-pickers";

type Db = PostgresJsDatabase<typeof schema>;

export type DatePrecision = "day" | "month" | "year";

export interface PromotionPlan {
  objectId: number;
  action: "create" | "update";
  videoId: number | null;
  /** Why the object is not promoted, when it is not. */
  skipped: string | null;
  title: string;
  kind: string | null;
  date: string | null;
  datePrecision: DatePrecision | null;
  /** The date as reviewed, when it is not YYYY, YYYY-MM or YYYY-MM-DD. */
  badDate: string | null;
  territoryId: number | null;
  /** The promotion as reviewed, when no territory matched it. */
  unmatchedPromotion: string | null;
  wrestlerIds: number[];
  /** Names no curated wrestler matched; they go to pending_wrestlers. */
  unmatchedWrestlers: string[];
  /** Names more than one curated wrestler matched; left off for Josh. */
  ambiguousWrestlers: string[];
}

export interface PromotionReport {
  plans: PromotionPlan[];
  written: number;
}

export function parseVideoDate(raw: string | null | undefined): {
  date: string | null;
  precision: DatePrecision | null;
  bad: string | null;
} {
  const s = raw?.trim();
  if (!s) return { date: null, precision: null, bad: null };
  if (/^\d{4}$/.test(s)) return { date: s, precision: "year", bad: null };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return { date: s, precision: "month", bad: null };
  if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s))
    return { date: s, precision: "day", bad: null };
  return { date: null, precision: null, bad: s };
}

const VIDEO_KINDS = new Set([
  "match",
  "full_show",
  "interview",
  "commercial",
  "documentary",
  "other",
]);

async function loadIndexes(db: Db) {
  const wrestlers: NameIndex = (await loadWrestlerIndex(db)).index;
  const resolved = await db.execute<{
    id: number;
    normalized_name: string;
    resolved_wrestler_id: number;
  }>(
    sql`SELECT id, normalized_name, resolved_wrestler_id FROM pending_wrestlers WHERE resolved_wrestler_id IS NOT NULL`,
  );
  const pendingResolved = new Map(resolved.map((r) => [r.normalized_name, r.resolved_wrestler_id]));
  const pendingById = new Map(resolved.map((r) => [r.id, r.resolved_wrestler_id]));
  const territories: NameIndex = (await loadTerritoryIndex(db)).index;
  return { wrestlers, pendingResolved, pendingById, territories };
}

type Candidate = {
  object_id: number;
  key: string;
  source_title: string | null;
  source_url: string | null;
  source_channel: string | null;
  duration_s: number | null;
  kind: string | null;
  guessed: { promotion?: string | null; date?: string | null; wrestlers?: string[] } | null;
  territory_id: number | null;
  /** The review's picked wrestlers in order; empty for a review saved as names. */
  picks: { wrestler_id: number | null; pending_wrestler_id: number | null; name: string }[] | null;
  video_id: number | null;
  web_bucket: string | null;
  web_key: string | null;
};

/**
 * Kept videos never promoted, or reviewed again since their last promotion.
 * The newest review with a decision is Josh's current one.
 */
async function candidates(db: Db): Promise<Candidate[]> {
  return db.execute<Candidate>(sql`
    SELECT o.id AS object_id, o.key, o.source_title, o.source_url, o.source_channel, o.duration_s,
           lr.kind, lr.guessed, lr.territory_id, picks.picks,
           v.id AS video_id, web.bucket AS web_bucket, web.key AS web_key
      FROM lake.objects o
      JOIN LATERAL (
        SELECT r.id, r.decision, r.kind, r.guessed, r.territory_id, r.decided_at
          FROM lake.reviews r
         WHERE r.object_id = o.id AND r.decision IS NOT NULL
         ORDER BY r.decided_at DESC, r.id DESC
         LIMIT 1
      ) lr ON true
      LEFT JOIN LATERAL (
        SELECT json_agg(json_build_object(
                 'wrestler_id', rw.wrestler_id,
                 'pending_wrestler_id', rw.pending_wrestler_id,
                 'name', COALESCE(w.primary_ring_name, pw.printed_name))
               ORDER BY rw.position) AS picks
          FROM lake.review_wrestlers rw
          LEFT JOIN wrestlers w ON w.id = rw.wrestler_id
          LEFT JOIN pending_wrestlers pw ON pw.id = rw.pending_wrestler_id
         WHERE rw.review_id = lr.id
      ) picks ON true
      LEFT JOIN videos v ON v.lake_object_id = o.id
      LEFT JOIN LATERAL (
        SELECT d.bucket, d.key FROM lake.derivatives d
         WHERE d.object_id = o.id AND d.purpose = 'web'
         ORDER BY d.made_at DESC, d.id DESC
         LIMIT 1
      ) web ON true
     WHERE lr.decision = 'keep'
       AND o.content_type LIKE 'video/%'
       AND NOT EXISTS (
         SELECT 1 FROM lake.promotions p
          WHERE p.object_id = o.id AND p.target_table = 'videos' AND p.promoted_at >= lr.decided_at
       )
     ORDER BY o.id`);
}

function plan(c: Candidate, idx: Awaited<ReturnType<typeof loadIndexes>>): PromotionPlan {
  const g = c.guessed ?? {};
  const { date, precision, bad } = parseVideoDate(g.date);
  const p: PromotionPlan = {
    objectId: c.object_id,
    action: c.video_id ? "update" : "create",
    videoId: c.video_id,
    skipped: null,
    title: c.source_title?.trim() || (c.key.split("/").pop() ?? c.key).replace(/\.[^.]+$/, ""),
    kind: c.kind,
    date,
    datePrecision: precision,
    badDate: bad,
    territoryId: null,
    unmatchedPromotion: null,
    wrestlerIds: [],
    unmatchedWrestlers: [],
    ambiguousWrestlers: [],
  };
  if (c.kind && !VIDEO_KINDS.has(c.kind)) p.skipped = `kind is ${c.kind}`;

  const promotion = g.promotion?.trim();
  if (c.territory_id !== null) p.territoryId = c.territory_id;
  else if (promotion) {
    const ids = idx.territories.get(normalizeName(promotion));
    if (ids?.size === 1) p.territoryId = [...ids][0];
    else p.unmatchedPromotion = promotion;
  }

  if (c.picks && c.picks.length > 0) {
    for (const pick of c.picks) {
      const id =
        pick.wrestler_id ??
        (pick.pending_wrestler_id !== null
          ? idx.pendingById.get(pick.pending_wrestler_id)
          : undefined);
      if (id === undefined) p.unmatchedWrestlers.push(pick.name);
      else if (!p.wrestlerIds.includes(id)) p.wrestlerIds.push(id);
    }
    return p;
  }

  for (const raw of g.wrestlers ?? []) {
    const name = raw.trim();
    if (!name) continue;
    const key = normalizeName(name);
    const ids = idx.wrestlers.get(key);
    let id: number | undefined;
    if (ids?.size === 1) id = [...ids][0];
    else if (ids && ids.size > 1) {
      p.ambiguousWrestlers.push(name);
      continue;
    } else id = idx.pendingResolved.get(key);
    if (id === undefined) p.unmatchedWrestlers.push(name);
    else if (!p.wrestlerIds.includes(id)) p.wrestlerIds.push(id);
  }
  return p;
}

async function write(db: Db, c: Candidate, p: PromotionPlan, by: string | null): Promise<number> {
  return db.transaction(async (tx) => {
    const [v] = await tx.execute<{ id: number }>(sql`
      INSERT INTO videos (lake_object_id, title, kind, video_date, video_date_precision, territory_id,
                          original_url, original_channel, web_bucket, web_key, duration_s)
      VALUES (${c.object_id}, ${p.title}, ${p.kind}, ${p.date}, ${p.datePrecision}, ${p.territoryId},
              ${c.source_url}, ${c.source_channel}, ${c.web_bucket}, ${c.web_key}, ${c.duration_s})
      ON CONFLICT (lake_object_id) DO UPDATE SET
        title = EXCLUDED.title, kind = EXCLUDED.kind, video_date = EXCLUDED.video_date,
        video_date_precision = EXCLUDED.video_date_precision, territory_id = EXCLUDED.territory_id,
        original_url = EXCLUDED.original_url, original_channel = EXCLUDED.original_channel,
        web_bucket = EXCLUDED.web_bucket, web_key = EXCLUDED.web_key, duration_s = EXCLUDED.duration_s,
        updated_at = now()
      RETURNING id`);

    await tx.execute(sql`DELETE FROM video_appearances WHERE video_id = ${v.id}`);
    for (const wid of p.wrestlerIds) {
      await tx.execute(
        sql`INSERT INTO video_appearances (video_id, wrestler_id) VALUES (${v.id}, ${wid})`,
      );
    }
    for (const name of p.unmatchedWrestlers) {
      await tx.execute(sql`
        INSERT INTO pending_wrestlers (printed_name, normalized_name, notes)
        VALUES (${name}, ${normalizeName(name)},
                ${`Named in review of lake object ${c.object_id} (video ${v.id}); no curated wrestler matched.`})
        ON CONFLICT (normalized_name) DO NOTHING`);
    }

    await tx.execute(sql`
      INSERT INTO lake.promotions (object_id, target_table, target_id, promoted_by)
      VALUES (${c.object_id}, 'videos', ${v.id}, ${by})`);
    await tx.execute(sql`
      UPDATE lake.objects SET stage = 'promoted'
       WHERE id = ${c.object_id} AND stage IN ('reviewed', 'cleaned')`);
    return v.id;
  });
}

/**
 * Plans the promotion of every kept video that needs it; with `apply`, writes
 * each plan that is not skipped. `by` is the auth_user id recorded in
 * lake.promotions.
 */
export async function promoteKeptVideos(
  db: Db,
  { apply, by }: { apply: boolean; by: string | null },
): Promise<PromotionReport> {
  const cs = await candidates(db);
  if (cs.length === 0) return { plans: [], written: 0 };
  const idx = await loadIndexes(db);
  const plans = cs.map((c) => plan(c, idx));
  let written = 0;
  if (apply) {
    for (let i = 0; i < cs.length; i++) {
      if (plans[i].skipped) continue;
      plans[i].videoId = await write(db, cs[i], plans[i], by);
      written++;
    }
  }
  return { plans, written };
}
