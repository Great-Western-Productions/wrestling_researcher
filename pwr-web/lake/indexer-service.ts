// The indexer as a service: index pw-raw, write machine guesses for new
// videos (lake/guess.ts), fetch transcripts for kept videos, OCR magazine
// PDFs, sleep, repeat. `--once` runs one pass and exits. Runs from the `lake`
// image (pwr-web/Dockerfile) on Frontera.
//
// Environment:
//   DATABASE_URL                     pwr-db
//   PWR_LAKE_S3_ENDPOINT             Silo, e.g. http://silo:9000
//   PWR_LAKE_S3_ACCESS_KEY_ID        the pw-lake user
//   PWR_LAKE_S3_SECRET_ACCESS_KEY
//   PWR_LAKE_RAW_BUCKET              default pw-raw
//   PWR_LAKE_CURATED_BUCKET          default pw-curated
//   PWR_LAKE_INTERVAL_S              seconds between passes, default 900
//   PWR_LAKE_INDEX_LIMIT             new objects per pass, default no limit
//   PWR_LAKE_OCR_LIMIT               PDFs OCRed per pass, default 5
//   PWR_LAKE_OCR_PAGES               pages OCRed at once, default 8
//   PWR_LAKE_WEB_LIMIT               kept videos copied or cut per pass, default 2
//   YOUTUBE_TRANSCRIPT_IO_TOKEN      youtube-transcript.io; no transcripts when unset

import { db, sql } from "@/lib/db/client";
import { guessPending } from "./guess";
import { indexBucket } from "./indexer";
import { probePdf, probeVideo, thumbPdf, thumbVideo } from "./probe";
import { type OcrFailures, ocrPending } from "./steps/magazine-text";
import { transcribePending } from "./steps/video-transcript";
import { type WebFailures, webPending } from "./steps/video-web";
import { S3Store, s3ConfigFromEnv } from "./storage";
import { ocrTools } from "./text/ocr-tools";
import { videoTools } from "./text/video-tools";
import { fetchTranscripts } from "./transcripts/client";
import { fetchYoutubeInfo } from "./youtube";

const once = process.argv.includes("--once");
const rawBucket = process.env.PWR_LAKE_RAW_BUCKET ?? "pw-raw";
const curatedBucket = process.env.PWR_LAKE_CURATED_BUCKET ?? "pw-curated";
const intervalS = Number.parseInt(process.env.PWR_LAKE_INTERVAL_S ?? "900", 10);
const limitEnv = process.env.PWR_LAKE_INDEX_LIMIT;
const limit = limitEnv ? Number.parseInt(limitEnv, 10) : undefined;
const ocrLimit = Number.parseInt(process.env.PWR_LAKE_OCR_LIMIT ?? "5", 10);
const ocrPages = Number.parseInt(process.env.PWR_LAKE_OCR_PAGES ?? "8", 10);
const webLimit = Number.parseInt(process.env.PWR_LAKE_WEB_LIMIT ?? "2", 10);
const transcriptToken = process.env.YOUTUBE_TRANSCRIPT_IO_TOKEN;

const store = new S3Store(s3ConfigFromEnv());
const tools = { probeVideo, probePdf, thumbVideo, thumbPdf, fetchYoutubeInfo };
const log = (line: string) => console.log(`${new Date().toISOString()} lake-indexer ${line}`);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
    log(`${signal}: stopping after this pass`);
  });
}

/** Runs one step of a pass; a failure is logged and the next step still runs. */
async function step(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    log(`${name} failed: ${(err as Error).message}`);
    if (once) process.exitCode = 1;
  }
}

const ocrFailures: OcrFailures = new Map();
const webFailures: WebFailures = new Map();

async function main() {
  do {
    await step("index", async () => {
      await indexBucket({ db, store, tools, rawBucket, curatedBucket, limit, log });
      const guessed = await guessPending(db);
      if (guessed > 0) log(`guessed ${guessed} videos`);
    });
    if (transcriptToken && !stopping) {
      await step("transcripts", () =>
        transcribePending({
          db,
          store,
          curatedBucket,
          fetch: (ids, onBatch) => fetchTranscripts(ids, transcriptToken, undefined, onBatch),
          log,
        }),
      );
    }
    if (!stopping) {
      await step("ocr", () =>
        ocrPending({
          db,
          store,
          tools: ocrTools,
          curatedBucket,
          limit: ocrLimit,
          pageConcurrency: ocrPages,
          failures: ocrFailures,
          log,
        }),
      );
    }
    if (!stopping) {
      await step("web", () =>
        webPending({
          db,
          store,
          tools: videoTools,
          curatedBucket,
          limit: webLimit,
          failures: webFailures,
          log,
        }),
      );
    }
    if (once || stopping) break;
    for (let waited = 0; waited < intervalS && !stopping; waited++) {
      await new Promise((r) => setTimeout(r, 1000));
    }
  } while (!stopping);
  await sql.end();
}

void main();
