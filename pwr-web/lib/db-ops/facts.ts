// Facts highlighted on magazine pages (Kaneo WBK-381). Saving one writes a
// lake.facts row and nothing else.

import { and, asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { ObjectStore } from "@/lake/storage";
import type * as schema from "@/lib/db/schema";
import { auth_user } from "@/lib/db/schema";
import { lake_facts } from "@/lib/db/schema/lake";
import { quoteOf, snapRange } from "@/lib/lake/facts";
import { readPage } from "@/lib/lake/magazines";
import { getOcrMagazine } from "@/lib/queries/magazines";

type Db = PostgresJsDatabase<typeof schema>;

export interface FactInput {
  objectId: number;
  page: number;
  /** Code points into the page text, as the reader sent them. */
  start: number;
  end: number;
  /** The text the reader showed for the selection. */
  quote: string;
  note: string | null;
  createdBy: string | null;
}

export type SaveResult = { ok: true; id: number } | { ok: false; error: string };

/**
 * Saves a passage of the magazine's newest OCR layer. The range is widened to
 * whole words, and the quote must match the page text at that range.
 */
export async function saveFact(db: Db, store: ObjectStore, input: FactInput): Promise<SaveResult> {
  const m = await getOcrMagazine(db, input.objectId);
  if (!m) return { ok: false, error: "No OCR'd magazine with that id." };
  const page = await readPage(store, m.layerBucket, m.layerKey, input.page);
  if (!page) return { ok: false, error: `The OCR layer has no page ${input.page}.` };
  if (page.unreadable) return { ok: false, error: "This page is unreadable." };
  const range = snapRange(page.words, input.start, input.end);
  if (!range) return { ok: false, error: "The selection holds no words." };
  const quote = quoteOf(page.text, range.start, range.end);
  if (quote !== input.quote) {
    return {
      ok: false,
      error: "The selection does not match the page text. Reload and try again.",
    };
  }
  const [row] = await db
    .insert(lake_facts)
    .values({
      object_id: m.id,
      derivative_id: m.layerId,
      page: input.page,
      start: range.start,
      end: range.end,
      quote,
      note: input.note,
      created_by: input.createdBy,
    })
    .returning({ id: lake_facts.id });
  return { ok: true, id: row.id };
}

export interface Fact {
  id: number;
  layerId: number;
  start: number;
  end: number;
  quote: string;
  note: string | null;
  savedBy: string | null;
  savedAt: Date;
}

/** A page's facts, in the order they appear in the text. */
export async function listFacts(db: Db, objectId: number, page: number): Promise<Fact[]> {
  return db
    .select({
      id: lake_facts.id,
      layerId: lake_facts.derivative_id,
      start: lake_facts.start,
      end: lake_facts.end,
      quote: lake_facts.quote,
      note: lake_facts.note,
      savedBy: auth_user.name,
      savedAt: lake_facts.created_at,
    })
    .from(lake_facts)
    .leftJoin(auth_user, eq(auth_user.id, lake_facts.created_by))
    .where(and(eq(lake_facts.object_id, objectId), eq(lake_facts.page, page)))
    .orderBy(asc(lake_facts.start), asc(lake_facts.id));
}
