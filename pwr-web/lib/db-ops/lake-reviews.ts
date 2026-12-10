import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { MatchTime } from "@/lake/matches";
import type { WrestlerPick } from "@/lake/picks";
import type * as schema from "@/lib/db/schema";
import { lake_objects, lake_review_wrestlers, lake_reviews } from "@/lib/db/schema/lake";
import { normalizeName } from "@/lib/dedup";
import { loadWrestlerIndex, uniqueMatch } from "@/lib/queries/lake-pickers";

type Db = PostgresJsDatabase<typeof schema>;

export const LAKE_DECISIONS = ["keep", "drop", "not_wrestling"] as const;
export type LakeDecision = (typeof LAKE_DECISIONS)[number];

export const LAKE_KINDS = [
  "match",
  "full_show",
  "interview",
  "commercial",
  "documentary",
  "not_wrestling",
  "other",
] as const;
export type LakeKind = (typeof LAKE_KINDS)[number];

export interface ReviewInput {
  decision: LakeDecision;
  kind: LakeKind | null;
  notes?: string | null;
  guessed?: { promotion?: string | null; date?: string | null; wrestlers?: string[] };
  matches?: MatchTime[];
  /** The promotion picked from territories; its name replaces guessed.promotion. */
  territoryId?: number | null;
  /**
   * The wrestlers picked on the form, in order; their names replace
   * guessed.wrestlers. A typed name that matches one curated wrestler is
   * stored as that wrestler, and any other name as a pending wrestler.
   */
  wrestlers?: WrestlerPick[];
  /** Copy the picked wrestlers of this earlier review instead. */
  wrestlersFrom?: number;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type PickRow = { wrestler_id: number | null; pending_wrestler_id: number | null; name: string };

/** Resolves picks to review_wrestlers rows, adding pending wrestlers as needed. */
async function resolvePicks(tx: Tx, objectId: number, picks: WrestlerPick[]): Promise<PickRow[]> {
  const { index, names } = await loadWrestlerIndex(tx);
  const rows: PickRow[] = [];
  const seen = new Set<string>();
  for (const p of picks) {
    let row: PickRow | null = null;
    if ("wrestlerId" in p) {
      const name = names.get(p.wrestlerId);
      if (name) row = { wrestler_id: p.wrestlerId, pending_wrestler_id: null, name };
    } else {
      const id = uniqueMatch(index, p.name);
      if (id !== null) {
        row = { wrestler_id: id, pending_wrestler_id: null, name: names.get(id) ?? p.name };
      } else if (normalizeName(p.name)) {
        const [pw] = await tx.execute<{
          id: number;
          printed_name: string;
          resolved_wrestler_id: number | null;
        }>(sql`
          INSERT INTO pending_wrestlers (printed_name, normalized_name, notes)
          VALUES (${p.name}, ${normalizeName(p.name)},
                  ${`Named in review of lake object ${objectId}; no single curated wrestler matched.`})
          ON CONFLICT (normalized_name) DO UPDATE SET normalized_name = EXCLUDED.normalized_name
          RETURNING id, printed_name, resolved_wrestler_id`);
        const resolved = pw.resolved_wrestler_id;
        row =
          resolved !== null && names.has(resolved)
            ? {
                wrestler_id: resolved,
                pending_wrestler_id: null,
                name: names.get(resolved) ?? p.name,
              }
            : { wrestler_id: null, pending_wrestler_id: pw.id, name: pw.printed_name };
      }
    }
    if (!row) continue;
    const key = row.wrestler_id !== null ? `w${row.wrestler_id}` : `p${row.pending_wrestler_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
  }
  return rows;
}

/**
 * Records Josh's decision on one object. Every decision is kept as its own
 * row; the newest one is the object's current decision. A keep moves the
 * object to stage `reviewed`; a drop or not-wrestling moves it to `dropped`,
 * which deletes nothing (the deletion list is approved separately).
 */
export async function recordReview(
  db: Db,
  objectId: number,
  input: ReviewInput,
  userId: string | null,
): Promise<number> {
  return db.transaction(async (tx) => {
    const [obj] = await tx
      .select({ id: lake_objects.id, stage: lake_objects.stage })
      .from(lake_objects)
      .where(eq(lake_objects.id, objectId))
      .for("update");
    if (!obj) throw new Error(`lake object ${objectId} not found`);

    const guessed: Record<string, unknown> = {
      ...(input.guessed ?? {}),
      ...(input.matches && input.matches.length > 0 ? { matches: input.matches } : {}),
    };

    let territoryId: number | null = null;
    if (input.territoryId != null) {
      const [t] = await tx.execute<{ id: number; name: string }>(
        sql`SELECT id, name FROM territories WHERE id = ${input.territoryId}`,
      );
      if (t) {
        territoryId = t.id;
        guessed.promotion = t.name;
      }
    }

    let picks: PickRow[] | null = null;
    if (input.wrestlers) picks = await resolvePicks(tx, objectId, input.wrestlers);
    else if (input.wrestlersFrom !== undefined) {
      const rows = await tx.execute<PickRow>(sql`
        SELECT rw.wrestler_id, rw.pending_wrestler_id,
               COALESCE(w.primary_ring_name, pw.printed_name) AS name
          FROM lake.review_wrestlers rw
          LEFT JOIN wrestlers w ON w.id = rw.wrestler_id
          LEFT JOIN pending_wrestlers pw ON pw.id = rw.pending_wrestler_id
         WHERE rw.review_id = ${input.wrestlersFrom}
         ORDER BY rw.position`);
      picks = rows.length > 0 ? rows.map((r) => ({ ...r })) : null;
    }
    if (picks) {
      if (picks.length > 0) guessed.wrestlers = picks.map((p) => p.name);
      else delete guessed.wrestlers;
    }

    const [row] = await tx
      .insert(lake_reviews)
      .values({
        object_id: objectId,
        decision: input.decision,
        kind: input.kind,
        notes: input.notes ?? null,
        guessed: Object.keys(guessed).length > 0 ? guessed : null,
        territory_id: territoryId,
        decided_by: userId,
      })
      .returning({ id: lake_reviews.id });
    if (picks && picks.length > 0) {
      await tx.insert(lake_review_wrestlers).values(
        picks.map((p, position) => ({
          review_id: row.id,
          position,
          wrestler_id: p.wrestler_id,
          pending_wrestler_id: p.pending_wrestler_id,
        })),
      );
    }

    // Later stages (cleaned, promoted) belong to later steps; a review only
    // moves an object between indexed, reviewed and dropped.
    if (["indexed", "reviewed", "dropped"].includes(obj.stage)) {
      await tx
        .update(lake_objects)
        .set({ stage: input.decision === "keep" ? "reviewed" : "dropped" })
        .where(eq(lake_objects.id, objectId));
    }
    return row.id;
  });
}

/**
 * A decision on its own, from the one-click buttons on the /lake list. The
 * kind, notes, guesses and match times of the object's newest decision carry
 * over, so changing the decision does not blank what the review form holds.
 * The picked promotion and wrestlers carry over too.
 * Not wrestling sets that kind, and a later keep or drop clears it. Machine
 * guesses never carry over: only Josh's own reviews do.
 */
export async function recordDecision(
  db: Db,
  objectId: number,
  decision: LakeDecision,
  userId: string | null,
): Promise<number> {
  const [prev] = await db
    .select({
      id: lake_reviews.id,
      kind: lake_reviews.kind,
      notes: lake_reviews.notes,
      guessed: lake_reviews.guessed,
      territory_id: lake_reviews.territory_id,
    })
    .from(lake_reviews)
    .where(and(eq(lake_reviews.object_id, objectId), isNotNull(lake_reviews.decision)))
    .orderBy(desc(lake_reviews.decided_at), desc(lake_reviews.id))
    .limit(1);

  const prevKind = (prev?.kind ?? null) as LakeKind | null;
  const kind: LakeKind | null =
    decision === "not_wrestling" ? "not_wrestling" : prevKind === "not_wrestling" ? null : prevKind;
  const { matches, ...guessed } = (prev?.guessed ?? {}) as NonNullable<ReviewInput["guessed"]> & {
    matches?: MatchTime[];
  };
  return recordReview(
    db,
    objectId,
    {
      decision,
      kind,
      notes: prev?.notes ?? null,
      guessed,
      matches,
      territoryId: prev?.territory_id ?? null,
      wrestlersFrom: prev?.id,
    },
    userId,
  );
}
