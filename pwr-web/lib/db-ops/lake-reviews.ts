import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { MatchTime } from "@/lake/matches";
import type * as schema from "@/lib/db/schema";
import { lake_objects, lake_reviews } from "@/lib/db/schema/lake";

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

    const guessed = {
      ...(input.guessed ?? {}),
      ...(input.matches && input.matches.length > 0 ? { matches: input.matches } : {}),
    };
    const [row] = await tx
      .insert(lake_reviews)
      .values({
        object_id: objectId,
        decision: input.decision,
        kind: input.kind,
        notes: input.notes ?? null,
        guessed: Object.keys(guessed).length > 0 ? guessed : null,
        decided_by: userId,
      })
      .returning({ id: lake_reviews.id });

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
    .select({ kind: lake_reviews.kind, notes: lake_reviews.notes, guessed: lake_reviews.guessed })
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
    { decision, kind, notes: prev?.notes ?? null, guessed, matches },
    userId,
  );
}
