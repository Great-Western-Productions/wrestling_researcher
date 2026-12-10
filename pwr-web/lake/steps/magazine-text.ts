// OCR text layers for magazine PDFs (docs/design/scrubbing/architecture.md,
// "Magazine PDFs"; Kaneo WBK-376). For each PDF with no `ocr` layer, every
// page is rasterized grayscale for Tesseract and as a display JPEG, and the
// page JSON and JPEG go under one prefix per run:
//
//   pw-curated/text/<object-id>/ocr-<YYYYMMDDTHHMMSS>/0001.json, 0001.jpg
//
// One `lake.derivatives` row per run, `purpose = 'ocr'`, `key` = the prefix,
// written after the last page so a half-done run is redone next pass.
//
// Pages are sized by their long side, not by dpi: archive.org PDFs declare
// page sizes from 4 to 30 inches tall, so a fixed dpi gives images from too
// small to read to 50 megapixels. 3300 px is 300 dpi on a letter page.
//
// Pages are read several at a time (`pageConcurrency`). A page that cannot
// be rendered or read is stored with empty text and an `unreadable` reason;
// a PDF fails only when no page at all can be read.
//
// A PDF that fails is set aside for an hour, then twice as long after each
// further failure, up to a day, so a few unreadable files cannot take every
// slot of every pass. The worker keeps that record in memory; a restart tries
// each failed PDF once more.

export const OCR_LONG_SIDE = 3300;
export const DISPLAY_LONG_SIDE = 1650;

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type * as schema from "@/lib/db/schema";
import { lake_derivatives } from "@/lib/db/schema/lake";
import type { ObjectStore } from "../storage";
import { parseTesseractTsv } from "../text/tesseract";
import { layerStamp } from "./stamp";

type Db = PostgresJsDatabase<typeof schema>;

export interface OcrTools {
  pageCount(file: string): Promise<number | null>;
  /** Renders one page with its longer side `longSide` pixels. */
  renderPage(
    file: string,
    page: number,
    longSide: number,
    format: "png" | "jpeg",
    out: string,
  ): Promise<void>;
  /** Tesseract's `tsv` output for one page image. */
  ocr(png: string): Promise<string>;
}

/** Failed PDFs by object id: how often they failed and when to try again. */
export type OcrFailures = Map<number, { tries: number; retryAt: Date }>;

const HOUR_MS = 60 * 60 * 1000;
const MAX_BACKOFF_MS = 24 * HOUR_MS;

export interface OcrOptions {
  db: Db;
  store: ObjectStore;
  tools: OcrTools;
  curatedBucket: string;
  /** PDFs per call; the next pass carries on. */
  limit?: number;
  /** Pages read at once; the box has cores to spare. Default 8. */
  pageConcurrency?: number;
  /** Kept by the caller across passes; failed PDFs wait their turn. */
  failures?: OcrFailures;
  log?: (line: string) => void;
  now?: () => Date;
}

type Pending = { id: number; bucket: string; key: string };

const pad = (n: number) => String(n).padStart(4, "0");

/** Runs `fn` for pages 1..count, at most `width` at a time. */
async function eachPage(count: number, width: number, fn: (page: number) => Promise<void>) {
  let next = 1;
  const lane = async () => {
    while (next <= count) await fn(next++);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, count)) }, lane));
}

/** OCRs PDFs that have no layer yet; returns how many it finished. */
export async function ocrPending(opts: OcrOptions): Promise<number> {
  const { db, store, tools, curatedBucket } = opts;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? (() => new Date());
  const failures = opts.failures;
  const waiting = [...(failures ?? [])].filter(([, f]) => f.retryAt > now()).map(([id]) => id);

  const pending = await db.execute<Pending>(sql`
    SELECT o.id, o.bucket, o.key FROM lake.objects o
     WHERE o.content_type = 'application/pdf'
       AND o.duplicate_of IS NULL
       AND o.stage <> 'dropped'
       AND NOT EXISTS (SELECT 1 FROM lake.derivatives d WHERE d.object_id = o.id AND d.purpose = 'ocr')
       ${
         waiting.length
           ? sql`AND o.id NOT IN (${sql.join(
               waiting.map((id) => sql`${id}`),
               sql`, `,
             )})`
           : sql``
       }
     ORDER BY o.id
     ${opts.limit !== undefined ? sql`LIMIT ${opts.limit}` : sql``}`);

  let done = 0;
  for (const obj of pending) {
    const work = await mkdtemp(path.join(tmpdir(), "pwr-ocr-"));
    try {
      const pdf = path.join(work, "in.pdf");
      await store.download(obj.bucket, obj.key, pdf);
      const pages = await tools.pageCount(pdf);
      if (!pages) throw new Error("no page count");

      const prefix = `text/${obj.id}/ocr-${layerStamp(now())}`;
      let read = 0;
      await eachPage(pages, opts.pageConcurrency ?? 8, async (p) => {
        const png = path.join(work, `page-p${p}.png`);
        const jpg = path.join(work, `page-p${p}.jpg`);
        try {
          // Only rendering and OCR count against the page: a storage failure
          // fails the whole run, which is retried, so a readable page is
          // never stored as unreadable.
          let page: ReturnType<typeof parseTesseractTsv>;
          try {
            await tools.renderPage(pdf, p, OCR_LONG_SIDE, "png", png);
            await tools.renderPage(pdf, p, DISPLAY_LONG_SIDE, "jpeg", jpg);
            page = parseTesseractTsv(await tools.ocr(png));
          } catch (err) {
            // One damaged page keeps its place in the layer with no text, so
            // the rest of the magazine is still read.
            const reason = (err as Error).message.split("\n")[0];
            await store.put(
              curatedBucket,
              `${prefix}/${pad(p)}.json`,
              JSON.stringify({
                page: p,
                width: 0,
                height: 0,
                text: "",
                words: [],
                unreadable: reason,
              }),
              "application/json",
            );
            log(`ocr object ${obj.id} page ${p} unreadable: ${reason}`);
            return;
          }
          await store.put(
            curatedBucket,
            `${prefix}/${pad(p)}.json`,
            JSON.stringify({ page: p, ...page }),
            "application/json",
          );
          await store.put(
            curatedBucket,
            `${prefix}/${pad(p)}.jpg`,
            await readFile(jpg),
            "image/jpeg",
          );
          read++;
        } finally {
          await rm(png, { force: true });
          await rm(jpg, { force: true });
        }
      });
      if (read === 0) throw new Error(`none of ${pages} pages could be read`);
      await db.insert(lake_derivatives).values({
        object_id: obj.id,
        purpose: "ocr",
        bucket: curatedBucket,
        key: prefix,
        made_by: "tesseract",
      });
      done++;
      failures?.delete(obj.id);
      log(`ocr object ${obj.id}: ${read} of ${pages} pages`);
    } catch (err) {
      const tries = (failures?.get(obj.id)?.tries ?? 0) + 1;
      const wait = Math.min(HOUR_MS * 2 ** (tries - 1), MAX_BACKOFF_MS);
      failures?.set(obj.id, { tries, retryAt: new Date(now().getTime() + wait) });
      log(`ocr failed for object ${obj.id} (${obj.key}), try ${tries}: ${(err as Error).message}`);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
  return done;
}
