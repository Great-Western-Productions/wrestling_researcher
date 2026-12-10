// Lookups behind the promotion and wrestler pickers on the /lake/<id> review
// form (Kaneo WBK-377), and the name matching the review save and the
// promotion script share. A name matches a curated row when its normalized
// form equals the row's name or one of its other names, and only one row
// carries it.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { normalizeName } from "@/lib/dedup";

type Db = PostgresJsDatabase<typeof schema>;

export type PickerHit = { id: number; label: string; detail: string | null };

/** normalized name → ids that carry it. */
export type NameIndex = Map<string, Set<number>>;

function splitNames(...values: (string | null)[]): string[] {
  return values
    .flatMap((v) => (v ? v.split(/[|;,]/) : []))
    .map((s) => s.trim())
    .filter(Boolean);
}

function addName(index: NameIndex, name: string, id: number) {
  const key = normalizeName(name);
  if (!key) return;
  const ids = index.get(key) ?? new Set<number>();
  ids.add(id);
  index.set(key, ids);
}

/** The one id a name matches, or null when it matches none or several. */
export function uniqueMatch(index: NameIndex, name: string): number | null {
  const ids = index.get(normalizeName(name));
  return ids?.size === 1 ? [...ids][0] : null;
}

export async function loadWrestlerIndex(
  db: Db,
): Promise<{ index: NameIndex; names: Map<number, string> }> {
  const ws = await db.execute<{
    id: number;
    primary_ring_name: string;
    other_ring_names: string | null;
  }>(sql`SELECT id, primary_ring_name, other_ring_names FROM wrestlers`);
  const index: NameIndex = new Map();
  const names = new Map<number, string>();
  for (const w of ws) {
    names.set(w.id, w.primary_ring_name);
    for (const n of [w.primary_ring_name, ...splitNames(w.other_ring_names)])
      addName(index, n, w.id);
  }
  return { index, names };
}

export async function loadTerritoryIndex(
  db: Db,
): Promise<{ index: NameIndex; names: Map<number, string> }> {
  const ts = await db.execute<{
    id: number;
    name: string;
    short_name: string | null;
    aliases: string | null;
  }>(sql`SELECT id, name, short_name, aliases FROM territories`);
  const index: NameIndex = new Map();
  const names = new Map<number, string>();
  for (const t of ts) {
    names.set(t.id, t.name);
    for (const n of [t.name, ...splitNames(t.short_name, t.aliases)]) addName(index, n, t.id);
  }
  return { index, names };
}

function likeAny(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function prefix(q: string): string {
  return `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function searchWrestlers(db: Db, q: string, limit = 10): Promise<PickerHit[]> {
  const s = q.trim();
  if (!s) return [];
  const rows = await db.execute<PickerHit>(sql`
    SELECT id, primary_ring_name AS label, NULLIF(other_ring_names, '') AS detail
      FROM wrestlers
     WHERE primary_ring_name ILIKE ${likeAny(s)} OR other_ring_names ILIKE ${likeAny(s)}
     ORDER BY (primary_ring_name ILIKE ${prefix(s)}) DESC, primary_ring_name, id
     LIMIT ${limit}`);
  return rows.map((r) => ({ ...r }));
}

export async function searchTerritories(db: Db, q: string, limit = 10): Promise<PickerHit[]> {
  const s = q.trim();
  if (!s) return [];
  const rows = await db.execute<PickerHit>(sql`
    SELECT id, name AS label, NULLIF(short_name, '') AS detail
      FROM territories
     WHERE name ILIKE ${likeAny(s)} OR short_name ILIKE ${likeAny(s)} OR aliases ILIKE ${likeAny(s)}
     ORDER BY (name ILIKE ${prefix(s)} OR short_name ILIKE ${prefix(s)}) DESC, name, id
     LIMIT ${limit}`);
  return rows.map((r) => ({ ...r }));
}

/**
 * Typed names as the form should show them: matched to a curated wrestler
 * where one matches, left as the name otherwise. Writes nothing.
 */
export async function resolveWrestlerNames(
  db: Db,
  names: string[],
): Promise<{ wrestlerId: number | null; name: string }[]> {
  if (names.length === 0) return [];
  const { index, names: labels } = await loadWrestlerIndex(db);
  return names.map((name) => {
    const id = uniqueMatch(index, name);
    return id === null
      ? { wrestlerId: null, name }
      : { wrestlerId: id, name: labels.get(id) ?? name };
  });
}

/** A typed promotion matched to its territory, or null. Writes nothing. */
export async function resolveTerritoryName(
  db: Db,
  name: string | null | undefined,
): Promise<{ id: number; name: string } | null> {
  if (!name?.trim()) return null;
  const { index, names } = await loadTerritoryIndex(db);
  const id = uniqueMatch(index, name);
  return id === null ? null : { id, name: names.get(id) ?? name };
}
