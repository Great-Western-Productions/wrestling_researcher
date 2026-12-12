// Facts highlighted on a magazine page (Kaneo WBK-381). A fact is a range of
// the page's OCR text, counted in code points like the word boxes, plus a note.

import type { MagazinePage } from "./magazines";

type Words = MagazinePage["words"];

export interface Range {
  start: number;
  end: number;
}

/** Widens [a, b) to the whole words it touches; null when it touches none. */
export function snapRange(words: Words, a: number, b: number): Range | null {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (lo === hi) return null;
  let start = -1;
  let end = -1;
  for (const [ws, we] of words) {
    if (we <= lo || ws >= hi) continue;
    if (start < 0 || ws < start) start = ws;
    if (we > end) end = we;
  }
  return start < 0 ? null : { start, end };
}

export function quoteOf(text: string, start: number, end: number): string {
  return Array.from(text).slice(start, end).join("");
}

export function cpToUtf16(text: string, cp: number): number {
  return Array.from(text).slice(0, cp).join("").length;
}

export function utf16ToCp(text: string, i: number): number {
  return Array.from(text.slice(0, i)).length;
}

export interface Segment {
  text: string;
  /** The facts covering this stretch of text. */
  ids: number[];
}

/** Splits the text at every highlighted range's start and end. */
export function segments(text: string, ranges: (Range & { id: number })[]): Segment[] {
  const chars = Array.from(text);
  const cuts = new Set([0, chars.length]);
  for (const r of ranges) {
    cuts.add(Math.max(0, Math.min(r.start, chars.length)));
    cuts.add(Math.max(0, Math.min(r.end, chars.length)));
  }
  const points = [...cuts].sort((x, y) => x - y);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [s, e] = [points[i], points[i + 1]];
    if (s === e) continue;
    out.push({
      text: chars.slice(s, e).join(""),
      ids: ranges.filter((r) => r.start <= s && r.end >= e).map((r) => r.id),
    });
  }
  return out.length > 0 ? out : [{ text, ids: [] }];
}

/** The boxes [x0, y0, x1, y1] of the words inside [start, end). */
export function boxesFor(words: Words, start: number, end: number): number[][] {
  return words
    .filter(([ws, we]) => ws < end && we > start)
    .map(([, , x0, y0, x1, y1]) => [x0, y0, x1, y1]);
}
