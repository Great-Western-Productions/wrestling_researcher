import { describe, expect, it } from "vitest";
import { parseTesseractTsv } from "@/lake/text/tesseract";
import { quoteAt } from "@/lib/lake/text-layer";

// Tesseract 5 `tsv` output, trimmed: level 1 page, 2 block, 3 paragraph,
// 4 line, 5 word. Empty words (conf -1) are layout rows.
const row = (cols: (string | number)[]) => cols.join("\t");
const HEAD =
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const TSV = [
  HEAD,
  row([1, 1, 0, 0, 0, 0, 0, 0, 2550, 3300, -1, ""]),
  row([2, 1, 1, 0, 0, 0, 200, 180, 900, 140, -1, ""]),
  row([3, 1, 1, 1, 0, 0, 200, 180, 900, 140, -1, ""]),
  row([4, 1, 1, 1, 1, 0, 200, 180, 700, 60, -1, ""]),
  row([5, 1, 1, 1, 1, 1, 212, 180, 186, 66, 95.1, "DICK"]),
  row([5, 1, 1, 1, 1, 2, 410, 180, 110, 66, 96.0, "THE"]),
  row([5, 1, 1, 1, 1, 3, 530, 180, 300, 66, 94.2, "BRUISER"]),
  row([4, 1, 1, 1, 2, 0, 200, 260, 800, 60, -1, ""]),
  row([5, 1, 1, 1, 2, 1, 212, 260, 250, 60, 91.0, "REGAINS"]),
  row([5, 1, 1, 1, 2, 2, 470, 260, 130, 60, 92.0, " "]),
  row([5, 1, 1, 1, 2, 3, 610, 260, 150, 60, 90.0, "CROWN"]),
  row([2, 1, 2, 0, 0, 0, 200, 400, 900, 200, -1, ""]),
  row([3, 1, 2, 1, 0, 0, 200, 400, 900, 200, -1, ""]),
  row([4, 1, 2, 1, 1, 0, 200, 400, 900, 60, -1, ""]),
  row([5, 1, 2, 1, 1, 1, 212, 400, 200, 60, 88.0, "Jose\u0301"]),
  row([5, 1, 2, 1, 1, 2, 420, 400, 120, 60, 88.0, "won."]),
  "",
].join("\n");

describe("parseTesseractTsv", () => {
  const page = parseTesseractTsv(TSV);

  it("takes the page size from the level 1 row", () => {
    expect(page.width).toBe(2550);
    expect(page.height).toBe(3300);
  });

  it("joins words with spaces, lines with newlines, blocks with a blank line", () => {
    expect(page.text).toBe("DICK THE BRUISER\nREGAINS CROWN\n\nJos\u00e9 won.");
  });

  it("gives each word its range in the text and its box", () => {
    expect(page.words).toHaveLength(7);
    expect(page.words[0]).toEqual([0, 4, 212, 180, 398, 246]);
    for (const [start, end] of page.words) {
      expect(quoteAt(page.text, { start, end }).trim()).toBe(quoteAt(page.text, { start, end }));
    }
    const jose = page.words[5];
    expect(quoteAt(page.text, { start: jose[0], end: jose[1] })).toBe("Jos\u00e9");
  });

  it("returns an empty page for a blank scan", () => {
    const blank = parseTesseractTsv(
      [HEAD, row([1, 1, 0, 0, 0, 0, 0, 0, 100, 200, -1, ""])].join("\n"),
    );
    expect(blank).toEqual({ width: 100, height: 200, text: "", words: [] });
  });
});
