import { describe, expect, it } from "vitest";
import { findQuote, normalize, quoteAt } from "@/lib/lake/text-layer";

describe("normalize", () => {
  it("composes to NFC", () => {
    expect(normalize("Jose\u0301")).toBe("Jos\u00e9");
  });
});

describe("quoteAt", () => {
  it("reads a code-point range", () => {
    // The emoji is two UTF-16 units and one code point.
    const text = "🏆 Bruiser wins";
    expect(quoteAt(text, { start: 2, end: 9 })).toBe("Bruiser");
  });
});

describe("findQuote", () => {
  const text = "DICK THE BRUISER\nREGAINS WWA CROWN\n\nThe Bruiser beat Crusher.";

  it("finds a quote and returns code-point offsets", () => {
    expect(findQuote(text, "REGAINS WWA")).toEqual({ start: 17, end: 28 });
  });

  it("matches across a line break typed as a space", () => {
    const r = findQuote(text, "BRUISER REGAINS");
    expect(r).not.toBeNull();
    expect(quoteAt(text, r as { start: number; end: number })).toBe("BRUISER\nREGAINS");
  });

  it("matches with extra whitespace in the quote", () => {
    expect(findQuote(text, "  The   Bruiser\tbeat ")).toEqual(findQuote(text, "The Bruiser beat"));
  });

  it("returns the first of two occurrences, or the next one after `from`", () => {
    const first = findQuote(text, "Bruiser");
    expect(first).toEqual({ start: 40, end: 47 });
    expect(findQuote(text, "BRUISER")).toEqual({ start: 9, end: 16 });
    expect(findQuote("a Bruiser and a Bruiser", "Bruiser", 3)).toEqual({ start: 16, end: 23 });
  });

  it("matches NFC text against a decomposed quote", () => {
    const t = normalize("Jos\u00e9 Lothario");
    expect(findQuote(t, "Jose\u0301 Lothario")).toEqual({ start: 0, end: 13 });
  });

  it("counts code points before the match", () => {
    expect(findQuote("🏆 Bruiser", "Bruiser")).toEqual({ start: 2, end: 9 });
  });

  it("returns null for a quote that is not there or is blank", () => {
    expect(findQuote(text, "Sheik")).toBeNull();
    expect(findQuote(text, "   ")).toBeNull();
  });
});
