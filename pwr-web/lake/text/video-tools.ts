// The shell side of web copies and match clips: ffmpeg from the `lake` image
// (pwr-web/Dockerfile), under `nice` so a long conversion never starves the
// rest of the box.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { VideoTools } from "../steps/video-web";

const run = promisify(execFile);

// H.264 and AAC in MP4 with the index at the front, which every browser
// plays and can seek before the whole file arrives.
const WEB = [
  "-map",
  "0:v:0",
  "-map",
  "0:a:0?",
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-crf",
  "23",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  "-b:a",
  "128k",
  "-ac",
  "2",
  "-movflags",
  "+faststart",
];

export const videoTools: VideoTools = {
  async transcode(src, out) {
    await run(
      "nice",
      ["-n", "10", "ffmpeg", "-nostdin", "-v", "error", "-y", "-i", src, ...WEB, out],
      {
        maxBuffer: 16 * 1024 * 1024,
      },
    );
  },
  async cut(src, start, end, out) {
    await run(
      "nice",
      [
        "-n",
        "10",
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-ss",
        String(start),
        "-to",
        String(end),
        "-i",
        src,
        ...WEB,
        out,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );
  },
};
