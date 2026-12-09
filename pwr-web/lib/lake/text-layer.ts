// Text layers (docs/design/scrubbing/architecture.md, section 2): the text a
// highlight points into. Offsets are Unicode code points into NFC text, start
// inclusive, end exclusive, so the worker, the app and the browser
// (`Array.from(text)`) count the same characters.

export interface TextRange {
  start: number;
  end: number;
}

export function normalize(text: string): string {
  return text.normalize("NFC");
}

/** The characters of `text` in a code-point range. */
export function quoteAt(text: string, range: TextRange): string {
  return Array.from(text).slice(range.start, range.end).join("");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Code points in `text` before UTF-16 index `index`. */
function codePointsBefore(text: string, index: number): number {
  return Array.from(text.slice(0, index)).length;
}

/**
 * Finds `quote` in `text` at or after code point `from`, letting any run of
 * whitespace in the quote match any run of whitespace in the text (a line
 * break typed as a space). Returns the code-point range, or null.
 */
export function findQuote(text: string, quote: string, from = 0): TextRange | null {
  const words = normalize(quote).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const re = new RegExp(words.map(escapeRegExp).join("\\s+"), "gu");
  re.lastIndex = Array.from(text).slice(0, from).join("").length;
  const m = re.exec(text);
  if (!m) return null;
  const start = codePointsBefore(text, m.index);
  return { start, end: start + Array.from(m[0]).length };
}
