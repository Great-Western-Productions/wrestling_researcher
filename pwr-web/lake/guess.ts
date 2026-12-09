// The machine's first pass at what a video is (docs/design/datalake.md,
// "3. Cleaned"): kind, promotion, date and wrestlers, read from the title and
// description and matched against `territories` and `wrestlers`. The result is
// a guess for Josh to correct on /lake, stored as a lake.reviews row with no
// decision; it is never a dataset fact.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { lake_reviews } from "@/lib/db/schema/lake";

type Db = PostgresJsDatabase<typeof schema>;

export type GuessKind =
  | "match"
  | "full_show"
  | "interview"
  | "commercial"
  | "documentary"
  | "not_wrestling";

export interface Guess {
  kind: GuessKind | null;
  promotion: string | null;
  date: string | null;
  wrestlers: string[];
}

export interface NameEntry {
  name: string;
  alts: string[];
}

export interface NameDictionary {
  territories: NameEntry[];
  wrestlers: NameEntry[];
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_RE = `(${MONTHS.join("|")}|${MONTHS.map((m) => m.slice(0, 3)).join("|")})\\.?`;
// The years the dataset covers; a later year in a title is usually the upload.
const YEAR_RE = "(19[4-9]\\d|200\\d)";

const pad = (n: number) => String(n).padStart(2, "0");
const monthNum = (m: string) =>
  MONTHS.findIndex((full) => full.startsWith(m.toLowerCase().slice(0, 3))) + 1;

export function guessDate(text: string): string | null {
  let m = new RegExp(`\\b${YEAR_RE}-(\\d{2})-(\\d{2})\\b`).exec(text);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2}),?\\s+${YEAR_RE}\\b`, "i").exec(text);
  if (m) return `${m[3]}-${pad(monthNum(m[1]))}-${pad(Number(m[2]))}`;
  m = new RegExp(`\\b(\\d{1,2})/(\\d{1,2})/${YEAR_RE}\\b`).exec(text);
  if (m && Number(m[1]) <= 12) return `${m[3]}-${pad(Number(m[1]))}-${pad(Number(m[2]))}`;
  m = new RegExp(`\\b${MONTH_RE}\\s+${YEAR_RE}\\b`, "i").exec(text);
  if (m) return `${m[2]}-${pad(monthNum(m[1]))}`;
  m = new RegExp(`\\b${YEAR_RE}\\b`).exec(text);
  return m ? m[1] : null;
}

const WRESTLING_WORDS =
  /\b(wrestl\w*|championship|heavyweight|tag team|title|belt|vs\.?|nwa|awa|wwf|wwa|wccw|mid-?south|territor\w*|grappl\w*|cage match|battle royal)\b/i;

/** Kind from the text and length; `wrestling` says whether any marker matched. */
export function guessKind(
  text: string,
  durationS: number | null,
  wrestling: boolean,
): GuessKind | null {
  if (!wrestling) return "not_wrestling";
  if (/\b(commercial|tv ad|advert\w*)\b/i.test(text)) return "commercial";
  if (/\bdocumentar(y|ies)\b/i.test(text)) return "documentary";
  if (/\b(interview|promo|shoot)\b/i.test(text)) return "interview";
  const long = durationS !== null && durationS >= 40 * 60;
  if (long || /\b(episode|full show|tv taping|full tv|program)\b/i.test(text)) return "full_show";
  if (/\bvs\.?\b|\bv\.\s/i.test(text)) return "match";
  return null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Short all-caps names (WWA) match case-sensitively; longer names ignore case. */
function mentions(text: string, name: string): boolean {
  const n = name.trim();
  if (n.length < 3) return false;
  const acronym = /^[A-Z0-9&-]{2,6}$/.test(n);
  if (!acronym && n.length < 4) return false;
  return new RegExp(
    `(^|[^\\p{L}\\p{N}])${escapeRegExp(n)}($|[^\\p{L}\\p{N}])`,
    acronym ? "u" : "iu",
  ).test(text);
}

function findAll(text: string, entries: NameEntry[]): string[] {
  const found: string[] = [];
  for (const e of entries) {
    if ([e.name, ...e.alts].some((n) => mentions(text, n)) && !found.includes(e.name))
      found.push(e.name);
  }
  return found;
}

export function guessFromText(
  video: { title: string | null; description: string | null; durationS: number | null },
  dict: NameDictionary,
): Guess {
  const text = [video.title, video.description].filter(Boolean).join("\n");
  const promotions = findAll(text, dict.territories);
  const wrestlers = findAll(text, dict.wrestlers);
  const wrestling = WRESTLING_WORDS.test(text) || promotions.length > 0 || wrestlers.length > 0;
  return {
    kind:
      guessKind(video.title ?? "", video.durationS, wrestling) ??
      guessKind(text, video.durationS, wrestling),
    promotion: promotions[0] ?? null,
    date: guessDate(video.title ?? "") ?? guessDate(text),
    wrestlers,
  };
}

function splitAlts(...values: (string | null)[]): string[] {
  return values
    .flatMap((v) => (v ? v.split(/[|;,]/) : []))
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function loadDictionary(db: Db): Promise<NameDictionary> {
  const territories = await db.execute<{
    name: string;
    short_name: string | null;
    aliases: string | null;
  }>(sql`SELECT name, short_name, aliases FROM territories`);
  const wrestlers = await db.execute<{
    primary_ring_name: string;
    other_ring_names: string | null;
  }>(sql`SELECT primary_ring_name, other_ring_names FROM wrestlers`);
  return {
    territories: territories.map((t) => ({
      name: t.name,
      alts: splitAlts(t.short_name, t.aliases),
    })),
    wrestlers: wrestlers.map((w) => ({
      name: w.primary_ring_name,
      alts: splitAlts(w.other_ring_names),
    })),
  };
}

/** Writes a machine guess for each catalogued video that has none. */
export async function guessPending(db: Db, limit = 500): Promise<number> {
  const pending = await db.execute<{
    id: number;
    source_title: string | null;
    key: string;
    duration_s: number | null;
    description: string | null;
  }>(sql`
    SELECT o.id, o.source_title, o.key, o.duration_s, o.raw_meta->>'description' AS description
      FROM lake.objects o
     WHERE o.content_type LIKE 'video/%' AND o.duplicate_of IS NULL
       AND NOT EXISTS (SELECT 1 FROM lake.reviews r WHERE r.object_id = o.id AND r.decision IS NULL)
     ORDER BY o.id
     LIMIT ${limit}`);
  if (pending.length === 0) return 0;
  const dict = await loadDictionary(db);
  for (const p of pending) {
    const g = guessFromText(
      {
        title: p.source_title ?? p.key.split("/").pop() ?? null,
        description: p.description,
        durationS: p.duration_s,
      },
      dict,
    );
    await db.insert(lake_reviews).values({
      object_id: p.id,
      decision: null,
      kind: g.kind,
      guessed: { promotion: g.promotion, date: g.date, wrestlers: g.wrestlers },
      notes: "machine guess",
      decided_by: null,
    });
  }
  return pending.length;
}
