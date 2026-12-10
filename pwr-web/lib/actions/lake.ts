"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseMatchLines } from "@/lake/matches";
import { parseWrestlerPicks } from "@/lake/picks";
import { requireSessionOrThrow } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { auth_user } from "@/lib/db/schema";
import {
  LAKE_DECISIONS,
  LAKE_KINDS,
  type LakeDecision,
  type LakeKind,
  recordDecision,
  recordReview,
} from "@/lib/db-ops/lake-reviews";
import { getStr } from "./_helpers";

async function reviewerId(): Promise<string | null> {
  const session = await requireSessionOrThrow();
  const id = (session.user as { id?: string } | undefined)?.id;
  if (id) return id;
  const email = session.user?.email;
  if (!email) return null;
  const [u] = await db
    .select({ id: auth_user.id })
    .from(auth_user)
    .where(eq(auth_user.email, email));
  return u?.id ?? null;
}

function safeNext(form: FormData, fallback: string): string {
  const next = getStr(form, "next");
  return next?.startsWith("/lake") ? next : fallback;
}

/** The one-click keep / drop / not wrestling buttons on the /lake list. */
export async function quickReviewAction(objectId: number, formData: FormData) {
  const userId = await reviewerId();
  const decision = getStr(formData, "decision") as LakeDecision | null;
  if (!decision || !LAKE_DECISIONS.includes(decision)) redirect(safeNext(formData, "/lake"));
  await recordDecision(db, objectId, decision, userId);
  revalidatePath("/lake");
  revalidatePath(`/lake/${objectId}`);
  redirect(safeNext(formData, "/lake"));
}

/**
 * The full review form on /lake/<id>: decision, kind, the picked promotion and
 * wrestlers, date and match times.
 */
export async function reviewAction(objectId: number, formData: FormData) {
  const userId = await reviewerId();
  const decision = getStr(formData, "decision") as LakeDecision | null;
  const kindRaw = getStr(formData, "kind");
  const kind = kindRaw && LAKE_KINDS.includes(kindRaw as LakeKind) ? (kindRaw as LakeKind) : null;
  const back = `/lake/${objectId}`;
  if (!decision || !LAKE_DECISIONS.includes(decision)) redirect(`${back}?error=decision`);

  const { matches, errors } = parseMatchLines(getStr(formData, "matches") ?? "");
  if (errors.length > 0) redirect(`${back}?error=${encodeURIComponent(errors.join("; "))}`);

  const wrestlers = parseWrestlerPicks(
    formData.getAll("wrestler").filter((v): v is string => typeof v === "string"),
  );
  const territoryRaw = getStr(formData, "territory_id");
  const territoryId = territoryRaw && /^\d+$/.test(territoryRaw) ? Number(territoryRaw) : null;

  await recordReview(
    db,
    objectId,
    {
      decision,
      kind,
      notes: getStr(formData, "notes"),
      guessed: {
        promotion: getStr(formData, "promotion"),
        date: getStr(formData, "date"),
      },
      matches,
      territoryId,
      wrestlers,
    },
    userId,
  );
  revalidatePath("/lake");
  revalidatePath(back);
  redirect(safeNext(formData, back));
}
