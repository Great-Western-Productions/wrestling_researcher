// Transcript text layers for kept videos (docs/design/scrubbing/architecture.md,
// "Video transcripts"; Kaneo WBK-376). Each kept video still on YouTube with
// no `transcript` layer is asked for once; the answer is written to
//
//   pw-curated/text/<object-id>/transcript-<YYYYMMDDTHHMMSS>.json
//
// with a `lake.derivatives` row, `purpose = 'transcript'`. A video with no
// captions gets an empty layer, so it is not asked for (and paid for) again.
// A video the service leaves out of its answer, or that a failed request
// never reached, is asked for next pass.

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { lake_derivatives } from "@/lib/db/schema/lake";
import type { ObjectStore } from "../storage";
import type { TranscriptLayer } from "../transcripts/client";
import { layerStamp } from "./stamp";

type Db = PostgresJsDatabase<typeof schema>;

export interface TranscriptOptions {
  db: Db;
  store: ObjectStore;
  /**
   * Asks for transcripts by YouTube id and hands each answered batch to
   * `onBatch` (lake/transcripts/client.ts, fetchTranscripts).
   */
  fetch: (
    ids: string[],
    onBatch: (layers: Map<string, TranscriptLayer>) => Promise<void>,
  ) => Promise<unknown>;
  curatedBucket: string;
  /** Videos per call; the next pass carries on. */
  limit?: number;
  log?: (line: string) => void;
  now?: () => Date;
}

type Pending = { id: number; youtube_id: string };

/** Writes transcript layers for kept videos; returns how many it wrote. */
export async function transcribePending(opts: TranscriptOptions): Promise<number> {
  const { db, store, curatedBucket } = opts;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());

  // The newest review with a decision is Josh's current one.
  const pending = await db.execute<Pending>(sql`
    SELECT o.id, o.youtube_id FROM lake.objects o
      JOIN LATERAL (
        SELECT r.decision FROM lake.reviews r
         WHERE r.object_id = o.id AND r.decision IS NOT NULL
         ORDER BY r.decided_at DESC, r.id DESC
         LIMIT 1
      ) lr ON true
     WHERE lr.decision = 'keep'
       AND o.youtube_id IS NOT NULL
       AND o.source_available IS DISTINCT FROM false
       AND NOT EXISTS (
         SELECT 1 FROM lake.derivatives d WHERE d.object_id = o.id AND d.purpose = 'transcript')
     ORDER BY o.id
     LIMIT ${opts.limit ?? 200}`);
  if (pending.length === 0) return 0;

  const ids = [...new Set(pending.map((p) => p.youtube_id))];
  const stamp = layerStamp(now());
  const answered = new Set<string>();

  // Each batch is written as it arrives, so a failure partway keeps the
  // batches already paid for and leaves only the rest pending.
  let written = 0;
  const writeBatch = async (layers: Map<string, TranscriptLayer>) => {
    for (const obj of pending) {
      const layer = layers.get(obj.youtube_id);
      if (!layer) continue;
      const key = `text/${obj.id}/transcript-${stamp}.json`;
      await store.put(curatedBucket, key, JSON.stringify(layer), "application/json");
      await db.insert(lake_derivatives).values({
        object_id: obj.id,
        purpose: "transcript",
        bucket: curatedBucket,
        key,
        made_by: "youtube-transcript.io",
      });
      written++;
    }
    for (const id of layers.keys()) answered.add(id);
  };

  let failure = "";
  try {
    await opts.fetch(ids, writeBatch);
  } catch (err) {
    failure = `, stopped: ${(err as Error).message}`;
  }
  const missing = ids.filter((id) => !answered.has(id)).length;
  log(`transcripts: ${written} written${missing ? `, ${missing} not answered` : ""}${failure}`);
  return written;
}
