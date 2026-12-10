// Browser copies and match clips for kept videos (docs/design/datalake.md,
// order of work item 7; Kaneo WBK-299). For each video whose newest review
// decision is keep:
//
// - A video that already plays in a browser (MP4 with H.264 video and AAC or
//   MP3 audio) is used as it is: its `web` derivative points at the raw file.
// - Any other video is converted with ffmpeg to H.264 and AAC with the index
//   at the front, to `pw-curated/web/<object-id>.mp4`.
// - Each match marked in the review ("Match times" on /lake/<id>) is cut to
//   `pw-curated/matches/<object-id>/<start>-<end>.mp4`, a `match` derivative.
//   A match added later is cut on the next pass.
//
// The promotion script copies the `web` derivative onto `videos.web_key`,
// which the player on /video/<id> streams; a video promoted before its copy
// existed gets the key here. ffmpeg runs in the `lake` image.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { lake_derivatives } from "@/lib/db/schema/lake";
import { videos } from "@/lib/db/schema/videos";
import type { MatchTime } from "../matches";
import type { ObjectStore } from "../storage";

type Db = PostgresJsDatabase<typeof schema>;

export interface VideoTools {
  /** Converts `src` to a browser-playable MP4 at `out`. */
  transcode(src: string, out: string): Promise<void>;
  /** Cuts seconds `start` to `end` of `src` to a browser-playable MP4 at `out`. */
  cut(src: string, start: number, end: number, out: string): Promise<void>;
}

/** Videos that failed, by object id, with the time to try again. */
export type WebFailures = Map<number, Date>;

export interface WebOptions {
  db: Db;
  store: ObjectStore;
  tools: VideoTools;
  curatedBucket: string;
  /** Videos per call; the next pass carries on. Default 2. */
  limit?: number;
  failures?: WebFailures;
  log?: (line: string) => void;
  now?: () => Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const PLAYS_AUDIO = new Set(["aac", "mp3"]);

type Pending = {
  id: number;
  bucket: string;
  key: string;
  content_type: string | null;
  video_codec: string | null;
  audio_codec: string | null;
  has_web: boolean;
  matches: MatchTime[] | null;
  cut: string[] | null;
};

export function playsInBrowser(o: Pick<Pending, "content_type" | "video_codec" | "audio_codec">) {
  return (
    o.content_type === "video/mp4" &&
    o.video_codec === "h264" &&
    (o.audio_codec === null || PLAYS_AUDIO.has(o.audio_codec))
  );
}

const pad = (n: number) => String(Math.round(n)).padStart(4, "0");
export const matchKey = (objectId: number, m: Pick<MatchTime, "start_s" | "end_s">) =>
  `matches/${objectId}/${pad(m.start_s)}-${pad(m.end_s)}.mp4`;

/** Makes the missing web copies and match clips; returns how many videos it finished. */
export async function webPending(opts: WebOptions): Promise<number> {
  const { db, store, tools, curatedBucket } = opts;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const failures = opts.failures;

  // The newest review with a decision is Josh's current one.
  const rows = await db.execute<Pending>(sql`
    SELECT o.id, o.bucket, o.key, o.content_type, o.video_codec, o.audio_codec,
           EXISTS (SELECT 1 FROM lake.derivatives d
                    WHERE d.object_id = o.id AND d.purpose = 'web') AS has_web,
           lr.guessed -> 'matches' AS matches,
           (SELECT array_agg(d.key) FROM lake.derivatives d
             WHERE d.object_id = o.id AND d.purpose = 'match') AS cut
      FROM lake.objects o
      JOIN LATERAL (
        SELECT r.decision, r.guessed FROM lake.reviews r
         WHERE r.object_id = o.id AND r.decision IS NOT NULL
         ORDER BY r.decided_at DESC, r.id DESC
         LIMIT 1
      ) lr ON true
     WHERE lr.decision = 'keep'
       AND o.content_type LIKE 'video/%'
       AND o.duplicate_of IS NULL
     ORDER BY o.id`);

  const todo = rows
    .map((r) => {
      const cut = new Set(r.cut ?? []);
      const clips = (Array.isArray(r.matches) ? r.matches : []).filter(
        (m) => m.end_s > m.start_s && !cut.has(matchKey(r.id, m)),
      );
      return { ...r, clips };
    })
    .filter((r) => !r.has_web || r.clips.length > 0)
    .filter((r) => !(failures?.get(r.id) && (failures.get(r.id) as Date) > now()))
    .slice(0, opts.limit ?? 2);

  let done = 0;
  for (const v of todo) {
    const work = await mkdtemp(path.join(tmpdir(), "pwr-web-"));
    try {
      const src = path.join(work, `in${path.extname(v.key) || ".bin"}`);
      await store.download(v.bucket, v.key, src);

      if (!v.has_web) {
        let web = { bucket: v.bucket, key: v.key, made_by: "as-is" };
        if (!playsInBrowser(v)) {
          const out = path.join(work, "web.mp4");
          await tools.transcode(src, out);
          web = { bucket: curatedBucket, key: `web/${v.id}.mp4`, made_by: "ffmpeg" };
          await store.putFile(web.bucket, web.key, out, "video/mp4");
        }
        await db.insert(lake_derivatives).values({ object_id: v.id, purpose: "web", ...web });
        // A video promoted before its copy existed plays it from now on;
        // promotion skips videos it already wrote.
        await db
          .update(videos)
          .set({ web_bucket: web.bucket, web_key: web.key, updated_at: new Date() })
          .where(eq(videos.lake_object_id, v.id));
      }

      for (const m of v.clips) {
        const out = path.join(work, "clip.mp4");
        await tools.cut(src, m.start_s, m.end_s, out);
        const key = matchKey(v.id, m);
        await store.putFile(curatedBucket, key, out, "video/mp4");
        await db.insert(lake_derivatives).values({
          object_id: v.id,
          purpose: "match",
          bucket: curatedBucket,
          key,
          made_by: "ffmpeg",
        });
        await rm(out, { force: true });
      }
      done++;
      failures?.delete(v.id);
      log(`web object ${v.id}: ${v.has_web ? "" : "copy, "}${v.clips.length} match clips`);
    } catch (err) {
      failures?.set(v.id, new Date(now().getTime() + DAY_MS));
      log(`web failed for object ${v.id} (${v.key}): ${(err as Error).message.split("\n")[0]}`);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
  return done;
}
