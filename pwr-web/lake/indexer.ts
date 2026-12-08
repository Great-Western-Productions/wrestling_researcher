// The lake indexer (docs/design/datalake.md, "2. Indexed"; Kaneo WBK-297).
//
// Lists pw-raw and writes one lake.objects row for each key that has none:
// size, SHA-256, ffprobe or pdfinfo facts, the metadata that came with the
// file, a thumbnail in pw-curated/thumbs/, and duplicate status. A re-run
// indexes nothing twice: (bucket, key) is unique and existing keys are skipped.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { lake_objects } from "@/lib/db/schema/lake";
import { classifyKey, contentTypeFor, isSidecar, mediaKindFor, youtubeUrl } from "./keys";
import { fromInfoJson, fromIssueJson, sidecarCandidates } from "./meta";
import type { VideoFacts } from "./probe";
import type { ObjectStore } from "./storage";
import type { YoutubeInfoResult } from "./youtube";

type Db = PostgresJsDatabase<typeof schema>;

export interface IndexerTools {
  probeVideo(file: string): Promise<VideoFacts>;
  probePdf(file: string): Promise<{ pages: number | null }>;
  thumbVideo(file: string, durationS: number | null, out: string): Promise<void>;
  thumbPdf(file: string, out: string): Promise<void>;
  fetchYoutubeInfo(id: string): Promise<YoutubeInfoResult>;
}

export interface IndexerOptions {
  db: Db;
  store: ObjectStore;
  tools: IndexerTools;
  rawBucket: string;
  curatedBucket: string;
  /** Stop after this many new objects; the next run carries on. */
  limit?: number;
  log?: (line: string) => void;
}

export interface IndexerResult {
  listed: number;
  indexed: number;
  failed: number;
  fetchedInfo: number;
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function parseJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function indexBucket(opts: IndexerOptions): Promise<IndexerResult> {
  const { db, store, tools, rawBucket, curatedBucket } = opts;
  const log = opts.log ?? (() => {});

  const listing: string[] = [];
  for await (const o of store.list(rawBucket)) listing.push(o.key);
  const present = new Set(listing);

  const rows = await db
    .select({ key: lake_objects.key })
    .from(lake_objects)
    .where(eq(lake_objects.bucket, rawBucket));
  const done = new Set(rows.map((r) => r.key));

  const queue = listing.filter((k) => !done.has(k));
  const result: IndexerResult = { listed: listing.length, indexed: 0, failed: 0, fetchedInfo: 0 };
  const work = await mkdtemp(path.join(tmpdir(), "pwr-lake-"));

  try {
    for (let i = 0; i < queue.length; i++) {
      if (opts.limit !== undefined && result.indexed >= opts.limit) break;
      const key = queue[i];
      if (done.has(key)) continue;
      try {
        const added = await indexOne(key);
        done.add(key);
        result.indexed++;
        // An info.json fetched for this video is itself a raw file: index it
        // in the same pass so the catalog matches the bucket listing.
        if (added && !present.has(added)) {
          present.add(added);
          queue.push(added);
          result.fetchedInfo++;
        }
      } catch (err) {
        result.failed++;
        log(`failed ${key}: ${(err as Error).message}`);
      }
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  result.listed = present.size;
  log(`listed ${result.listed}, indexed ${result.indexed}, failed ${result.failed}`);
  return result;

  /** Indexes one key; returns a raw key it wrote (a fetched info.json), if any. */
  async function indexOne(key: string): Promise<string | null> {
    const file = path.join(work, `obj-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await store.download(rawBucket, key, file);
    try {
      const size = (await stat(file)).size;
      const sha256 = await sha256Of(file);
      const facts = classifyKey(key);
      const kind = isSidecar(key) ? null : mediaKindFor(key);

      const row: typeof lake_objects.$inferInsert = {
        bucket: rawBucket,
        key,
        sha256,
        size_bytes: size,
        content_type: contentTypeFor(key),
        source_kind: facts.sourceKind,
        source_id: facts.sourceId,
        youtube_id: kind === "video" ? facts.youtubeId : null,
        source_url: facts.sourceUrl,
        source_title: facts.sourceTitle,
        captured_at: facts.capturedAt ? new Date(`${facts.capturedAt}T00:00:00Z`) : null,
        filed_under: facts.filedUnder,
      };
      let wrote: string | null = null;

      if (kind === "video") {
        Object.assign(row, toVideoColumns(await tools.probeVideo(file)));
        const meta = await findSidecar(key, facts.youtubeId);
        if (meta) {
          applyInfo(row, meta);
        } else if (facts.youtubeId) {
          const fetched = await tools.fetchYoutubeInfo(facts.youtubeId);
          row.source_checked_at = new Date();
          if (fetched.ok) {
            row.source_available = true;
            applyInfo(row, fetched.info);
            wrote = `youtube/${facts.youtubeId}/info.json`;
            await store.put(rawBucket, wrote, JSON.stringify(fetched.info), "application/json");
          } else {
            row.source_available = false;
            row.raw_meta = { fetch_error: fetched.error };
          }
        }
      } else if (kind === "pdf") {
        row.pages = (await tools.probePdf(file)).pages;
        const issue = await findSidecar(key, null);
        if (issue) {
          const f = fromIssueJson(issue);
          row.source_title = f.sourceTitle ?? row.source_title;
          row.source_id = f.sourceId ?? row.source_id;
          row.pages = row.pages ?? f.pages;
          row.raw_meta = issue;
        }
      }

      const inserted = await db
        .insert(lake_objects)
        .values(row)
        .onConflictDoNothing({ target: [lake_objects.bucket, lake_objects.key] })
        .returning({ id: lake_objects.id });
      const id = inserted[0]?.id;
      if (id === undefined) return wrote;

      await markDuplicate(id);

      if (kind) {
        const thumb = path.join(work, `thumb-${id}.jpg`);
        try {
          if (kind === "video") await tools.thumbVideo(file, row.duration_s ?? null, thumb);
          else await tools.thumbPdf(file, thumb);
          const thumbKey = `thumbs/${id}.jpg`;
          await store.put(curatedBucket, thumbKey, await readFile(thumb), "image/jpeg");
          await db
            .update(lake_objects)
            .set({ thumbnail_key: thumbKey })
            .where(eq(lake_objects.id, id));
        } catch (err) {
          log(`no thumbnail for ${key}: ${(err as Error).message}`);
        } finally {
          await rm(thumb, { force: true });
        }
      }
      return wrote;
    } finally {
      await rm(file, { force: true });
    }
  }

  async function findSidecar(
    key: string,
    youtubeId: string | null,
  ): Promise<Record<string, unknown> | null> {
    const candidates = sidecarCandidates(key);
    if (youtubeId)
      candidates.push(
        `youtube/${youtubeId}/${youtubeId}.info.json`,
        `youtube/${youtubeId}/info.json`,
      );
    for (const c of candidates) {
      if (!present.has(c)) continue;
      const parsed = parseJson(await store.getText(rawBucket, c));
      if (parsed) return parsed;
    }
    return null;
  }

  async function markDuplicate(id: number): Promise<void> {
    // The earliest original with the same bytes, or else the same YouTube
    // video downloaded again with different bytes.
    await db.execute(sql`
      UPDATE lake.objects o
      SET duplicate_of = (
        SELECT d.id FROM lake.objects d
        WHERE d.id < o.id AND d.duplicate_of IS NULL
          AND (d.sha256 = o.sha256 OR (o.youtube_id IS NOT NULL AND d.youtube_id = o.youtube_id))
        ORDER BY (d.sha256 = o.sha256) DESC, d.id
        LIMIT 1)
      WHERE o.id = ${id}`);
  }
}

function toVideoColumns(v: VideoFacts): Partial<typeof lake_objects.$inferInsert> {
  return {
    duration_s: v.durationS,
    width: v.width,
    height: v.height,
    video_codec: v.videoCodec,
    audio_codec: v.audioCodec,
  };
}

function applyInfo(row: typeof lake_objects.$inferInsert, info: Record<string, unknown>): void {
  const f = fromInfoJson(info);
  row.source_title = f.sourceTitle ?? row.source_title;
  row.source_channel = f.sourceChannel;
  row.source_published_at = f.sourcePublishedAt;
  row.youtube_id = row.youtube_id ?? f.youtubeId;
  row.source_url = f.sourceUrl ?? row.source_url ?? (f.youtubeId ? youtubeUrl(f.youtubeId) : null);
  row.raw_meta = slimInfo(info);
}

// yt-dlp's format, thumbnail and caption lists run to megabytes; the full file
// stays in pw-raw, and the catalog keeps the rest.
const BULKY = [
  "formats",
  "requested_formats",
  "thumbnails",
  "automatic_captions",
  "subtitles",
  "heatmap",
  "chapters",
];

export function slimInfo(info: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(info)) if (!BULKY.includes(k)) out[k] = v;
  return out;
}

/** Objects indexed for a bucket, for the "count matches the listing" check. */
export async function countIndexed(db: Db, bucket: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(lake_objects)
    .where(and(eq(lake_objects.bucket, bucket)));
  return r?.n ?? 0;
}
