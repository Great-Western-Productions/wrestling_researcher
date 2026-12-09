// Reads for official videos (WBK-300). Public, like other dataset reads.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";

type Db = PostgresJsDatabase<typeof schema>;

export type VideoDetail = {
  id: number;
  title: string;
  kind: string | null;
  video_date: string | null;
  video_date_precision: string | null;
  territory_id: number | null;
  territory_name: string | null;
  original_url: string | null;
  original_channel: string | null;
  original_online: boolean | null;
  web_bucket: string | null;
  web_key: string | null;
  duration_s: number | null;
  wrestlers: { id: number; name: string }[];
};

export async function getVideo(db: Db, id: number): Promise<VideoDetail | null> {
  const rows = await db.execute<VideoDetail>(sql`
    SELECT v.id, v.title, v.kind, v.video_date, v.video_date_precision, v.territory_id,
           t.name AS territory_name, v.original_url, v.original_channel,
           o.source_available AS original_online, v.web_bucket, v.web_key, v.duration_s,
           COALESCE((
             SELECT json_agg(json_build_object('id', w.id, 'name', w.primary_ring_name)
                             ORDER BY w.primary_ring_name)
               FROM video_appearances va JOIN wrestlers w ON w.id = va.wrestler_id
              WHERE va.video_id = v.id
           ), '[]'::json) AS wrestlers
      FROM videos v
      JOIN lake.objects o ON o.id = v.lake_object_id
      LEFT JOIN territories t ON t.id = v.territory_id
     WHERE v.id = ${id}`);
  return rows[0] ?? null;
}

export type WrestlerVideo = {
  id: number;
  title: string;
  kind: string | null;
  video_date: string | null;
  territory_name: string | null;
};

/** The videos a wrestler appears in, oldest first; undated ones last. */
export async function videosForWrestler(db: Db, wrestlerId: number): Promise<WrestlerVideo[]> {
  return db.execute<WrestlerVideo>(sql`
    SELECT v.id, v.title, v.kind, v.video_date, t.name AS territory_name
      FROM video_appearances va
      JOIN videos v ON v.id = va.video_id
      LEFT JOIN territories t ON t.id = v.territory_id
     WHERE va.wrestler_id = ${wrestlerId}
     ORDER BY v.video_date NULLS LAST, v.title`);
}
