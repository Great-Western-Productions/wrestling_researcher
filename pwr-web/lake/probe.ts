// Technical facts and thumbnails, from ffprobe, ffmpeg, pdfinfo and pdftoppm.
// The binaries come from the `lake` image (pwr-web/Dockerfile).

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const BIG = 64 * 1024 * 1024;

export interface VideoFacts {
  durationS: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  disposition?: { attached_pic?: number };
}

export function parseFfprobe(out: {
  format?: { duration?: string };
  streams?: FfprobeStream[];
}): VideoFacts {
  const streams = out.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === "audio");
  const duration = Number.parseFloat(out.format?.duration ?? "");
  return {
    durationS: Number.isFinite(duration) ? duration : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
  };
}

export function parsePdfinfo(out: string): { pages: number | null } {
  const m = /^Pages:\s+(\d+)/m.exec(out);
  return { pages: m ? Number.parseInt(m[1], 10) : null };
}

export async function probeVideo(path: string): Promise<VideoFacts> {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
    { maxBuffer: BIG },
  );
  return parseFfprobe(JSON.parse(stdout));
}

export async function probePdf(path: string): Promise<{ pages: number | null }> {
  const { stdout } = await run("pdfinfo", [path], { maxBuffer: BIG });
  return parsePdfinfo(stdout);
}

/** A JPEG 480 px wide, taken at 10% of the video's length. */
export async function thumbVideo(
  path: string,
  durationS: number | null,
  out: string,
): Promise<void> {
  const at = durationS && durationS > 0 ? (durationS * 0.1).toFixed(2) : "0";
  await run("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-ss",
    at,
    "-i",
    path,
    "-frames:v",
    "1",
    "-vf",
    "scale=480:-2",
    "-q:v",
    "4",
    out,
  ]);
}

/** The first page of a PDF as a JPEG 480 px wide. */
export async function thumbPdf(path: string, out: string): Promise<void> {
  // pdftoppm appends ".jpg" to the prefix it is given.
  const prefix = out.replace(/\.jpg$/, "");
  await run("pdftoppm", [
    "-f",
    "1",
    "-l",
    "1",
    "-singlefile",
    "-jpeg",
    "-scale-to-x",
    "480",
    "-scale-to-y",
    "-1",
    path,
    prefix,
  ]);
}
