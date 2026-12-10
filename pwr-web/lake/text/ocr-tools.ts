// The shell side of OCR: poppler's pdftoppm renders pages and Tesseract reads
// them. Both come from the `lake` image (pwr-web/Dockerfile). Tesseract runs
// under `nice` so OCR never starves the rest of the box.

import { execFile } from "node:child_process";
import { rename } from "node:fs/promises";
import { promisify } from "node:util";
import { probePdf } from "../probe";
import type { OcrTools } from "../steps/magazine-text";

const run = promisify(execFile);
const BIG = 64 * 1024 * 1024;

export const ocrTools: OcrTools = {
  pageCount: async (file) => (await probePdf(file)).pages,

  async renderPage(file, page, longSide, format, out) {
    const ext = format === "png" ? ".png" : ".jpg";
    const prefix = out.endsWith(ext) ? out.slice(0, -ext.length) : out;
    await run("pdftoppm", [
      "-f",
      String(page),
      "-l",
      String(page),
      "-scale-to",
      String(longSide),
      ...(format === "png" ? ["-png", "-gray"] : ["-jpeg", "-jpegopt", "quality=80"]),
      "-singlefile",
      file,
      prefix,
    ]);
    // pdftoppm appends the extension to the prefix it is given.
    if (`${prefix}${ext}` !== out) await rename(`${prefix}${ext}`, out);
  },

  async ocr(png) {
    const { stdout } = await run("nice", ["-n", "10", "tesseract", png, "-", "-l", "eng", "tsv"], {
      maxBuffer: BIG,
      // Pages run in parallel, so each Tesseract keeps to one thread.
      env: { ...process.env, OMP_THREAD_LIMIT: "1" },
    });
    return stdout;
  },
};
