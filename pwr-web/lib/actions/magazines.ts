"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { lakeStoreFromEnv } from "@/lake/storage";
import { requireSessionOrThrow } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { auth_user } from "@/lib/db/schema";
import { saveFact } from "@/lib/db-ops/facts";
import { getInt, getStr } from "./_helpers";

async function userId(): Promise<string | null> {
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

/** Saves the passage selected on a magazine page, with its note (Kaneo WBK-381). */
export async function saveFactAction(objectId: number, page: number, formData: FormData) {
  const createdBy = await userId();
  const back = `/magazines/${objectId}?page=${page}`;
  const store = lakeStoreFromEnv();
  const start = getInt(formData, "start");
  const end = getInt(formData, "end");
  const quote = formData.get("quote");
  if (!store || start === null || end === null || typeof quote !== "string") {
    redirect(`${back}&error=${encodeURIComponent("Select some text on the page first.")}`);
  }
  const r = await saveFact(db, store, {
    objectId,
    page,
    start,
    end,
    // A submitted form sends line breaks as CRLF.
    quote: quote.replace(/\r\n/g, "\n"),
    note: getStr(formData, "note")?.replace(/\r\n/g, "\n") ?? null,
    createdBy,
  });
  if (!r.ok) redirect(`${back}&error=${encodeURIComponent(r.error)}`);
  revalidatePath(`/magazines/${objectId}`);
  redirect(`${back}#fact-${r.id}`);
}
