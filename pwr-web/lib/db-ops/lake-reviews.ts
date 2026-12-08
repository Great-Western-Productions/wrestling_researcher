import { eq } from "drizzle-orm";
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
