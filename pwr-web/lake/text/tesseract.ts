// Tesseract's `tsv` output to a page of the OCR text layer
// (docs/design/scrubbing/architecture.md, "Magazine PDFs").

import { normalize } from "@/lib/lake/text-layer";

/** One word: its code-point range in `text` and its box, [start, end, x0, y0, x1, y1]. */
export type WordBox = [number, number, number, number, number, number];

export interface OcrPage {
  width: number;
  height: number;
  text: string;
  words: WordBox[];
}

/**
 * Words on a line are joined by a space, lines by `\n`, paragraphs and blocks
 * by `\n\n`. Line-end hyphens stay as printed.
 */
export function parseTesseractTsv(tsv: string): OcrPage {
  let width = 0;
  let height = 0;
  let text = "";
  let length = 0; // code points in `text`
  const words: WordBox[] = [];
  let prev: { block: string; par: string; line: string } | null = null;

  for (const line of tsv.split("\n").slice(1)) {
    const c = line.split("\t");
    if (c.length < 12) continue;
    const [level, , block, par, ln, , left, top, w, h] = c;
    if (level === "1") {
      width = Number(left) + Number(w);
      height = Number(top) + Number(h);
      continue;
    }
    if (level !== "5") continue;
    const word = normalize(c.slice(11).join("\t").trim());
    if (!word) continue;

    if (prev) {
      const sep = prev.block !== block || prev.par !== par ? "\n\n" : prev.line !== ln ? "\n" : " ";
      text += sep;
      length += sep.length;
    }
    const start = length;
    text += word;
    length += Array.from(word).length;
    const x0 = Number(left);
    const y0 = Number(top);
    words.push([start, length, x0, y0, x0 + Number(w), y0 + Number(h)]);
    prev = { block, par, line: ln };
  }
  return { width, height, text, words };
}
