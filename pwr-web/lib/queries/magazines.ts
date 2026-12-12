// Magazines with an OCR layer, for the reader (Kaneo WBK-380).

import { type SQL, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { issueLabel, periodicalName, periodicalOf } from "@/lib/lake/magazines";

type Db = PostgresJsDatabase<typeof schema>;

/** Josh checks facts against Inside Wrestling first (WBK-374), so it leads the list. */
const FIRST = "inside-wrestling";

export interface OcrMagazine {
  id: number;
  key: string;
  periodical: string;
  name: string;
  /** "May 1969", from issue.json or the key's YYYY-MM folder. */
  issue: string | null;
  /** The masthead or title from issue.json, else the file name. */
  title: string;
  pages: number | null;
  /** The newest OCR derivative's id. */
  layerId: number;
  layerBucket: string;
  layerKey: string;
}

export interface PeriodicalGroup {
  periodical: string;
  name: string;
  issues: OcrMagazine[];
}

type Row = {
  id: number;
  key: string;
  pages: number | null;
  source_title: string | null;
  issue: string | null;
  masthead: string | null;
  layer_id: number;
  layer_bucket: string;
  layer_key: string;
};

function select(where: SQL): SQL {
  return sql`
    SELECT o.id, o.key, o.pages, o.source_title,
           CASE WHEN jsonb_typeof(o.raw_meta->'issue') = 'string' THEN o.raw_meta->>'issue' END AS issue,
           CASE WHEN jsonb_typeof(o.raw_meta->'masthead') = 'string' THEN o.raw_meta->>'masthead' END AS masthead,
           d.id AS layer_id, d.bucket AS layer_bucket, d.key AS layer_key
      FROM lake.objects o
      JOIN LATERAL (
        SELECT d.id, d.bucket, d.key FROM lake.derivatives d
         WHERE d.object_id = o.id AND d.purpose = 'ocr'
         ORDER BY d.made_at DESC, d.id DESC
         LIMIT 1
      ) d ON true
     WHERE ${where}`;
}

function toMagazine(r: Row): OcrMagazine {
  const periodical = periodicalOf(r.key);
  const folder = /\/(\d{4}-\d{2})\//.exec(r.key)?.[1] ?? null;
  return {
    id: r.id,
    key: r.key,
    periodical,
    name: periodicalName(periodical),
    issue: issueLabel(r.issue ?? folder),
    title: r.masthead ?? r.source_title ?? r.key.split("/").pop() ?? r.key,
    pages: r.pages,
    layerId: Number(r.layer_id),
    layerBucket: r.layer_bucket,
    layerKey: r.layer_key,
  };
}

export async function listOcrMagazines(db: Db): Promise<PeriodicalGroup[]> {
  const rows = await db.execute<Row>(sql`${select(sql`true`)} ORDER BY o.key`);
  const groups = new Map<string, PeriodicalGroup>();
  for (const m of rows.map(toMagazine)) {
    const g = groups.get(m.periodical) ?? { periodical: m.periodical, name: m.name, issues: [] };
    g.issues.push(m);
    groups.set(m.periodical, g);
  }
  const rank = (g: PeriodicalGroup) =>
    g.periodical === FIRST ? 0 : g.periodical === "other" ? 2 : 1;
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export async function getOcrMagazine(db: Db, id: number): Promise<OcrMagazine | null> {
  const rows = await db.execute<Row>(select(sql`o.id = ${id}`));
  return rows[0] ? toMagazine(rows[0]) : null;
}
