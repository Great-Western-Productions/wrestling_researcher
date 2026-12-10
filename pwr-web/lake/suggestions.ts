// Typeahead results are tied to the query that produced them (Kaneo WBK-377).
// A picker shows, and lets Enter pick, only hits loaded for the text now in
// the field, so a reply to an older query can never be picked by mistake.

export type Loaded<T> = { q: string; hits: T[] } | null;

export function hitsFor<T>(loaded: Loaded<T>, text: string): T[] {
  const q = text.trim();
  return loaded && q && loaded.q === q ? loaded.hits : [];
}
