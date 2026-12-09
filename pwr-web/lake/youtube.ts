// Metadata for a YouTube video by id, without downloading it.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { youtubeUrl } from "./keys";

const run = promisify(execFile);

export type YoutubeInfoResult =
  | { ok: true; info: Record<string, unknown> }
  | { ok: false; gone: boolean; error: string };

// yt-dlp's wording when YouTube itself says the video is not there to watch.
// Anything else (DNS, timeouts, 429s, a missing binary) says nothing about
// the video and is tried again on the next pass.
const GONE = [
  /video unavailable/i,
  /private video/i,
  /video has been removed/i,
  /account associated with this video has been terminated/i,
  /no longer available/i,
];

export function isGoneError(stderr: string): boolean {
  return GONE.some((re) => re.test(stderr));
}

/**
 * `yt-dlp --skip-download --dump-single-json`. A deleted or private video
 * answers with an error, which is how the catalog learns the original is gone;
 * `gone` is false when the failure was operational and worth retrying.
 */
export async function fetchYoutubeInfo(id: string): Promise<YoutubeInfoResult> {
  try {
    const { stdout } = await run(
      "yt-dlp",
      ["--skip-download", "--dump-single-json", "--no-warnings", "--no-playlist", youtubeUrl(id)],
      { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
    );
    return { ok: true, info: JSON.parse(stdout) };
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    const error = (e.stderr || e.message || "yt-dlp failed").trim().slice(0, 2000);
    return { ok: false, gone: isGoneError(error), error };
  }
}
