import { describe, expect, it } from "vitest";
import { boxesFor, cpToUtf16, quoteOf, segments, snapRange, utf16ToCp } from "@/lib/lake/facts";
import type { MagazinePage } from "@/lib/lake/magazines";

// "Bruno won\nthe belt" : Bruno 0-5, won 6-9, the 10-13, belt 14-18
const WORDS: MagazinePage["words"] = [
  [0, 5, 10, 10, 60, 30],
  [6, 9, 70, 10, 100, 30],
  [10, 13, 10, 40, 40, 60],
  [14, 18, 50, 40, 90, 60],
];
const TEXT = "Bruno won\nthe belt";

describe("snapRange", () => {
  it("widens a selection to the whole words it touches", () => {
    expect(snapRange(WORDS, 2, 7)).toEqual({ start: 0, end: 9 });
  });

  it("keeps a selection already on word edges", () => {
    expect(snapRange(WORDS, 10, 18)).toEqual({ start: 10, end: 18 });
  });

  it("crosses a line break", () => {
    expect(snapRange(WORDS, 7, 12)).toEqual({ start: 6, end: 13 });
  });

  it("is null when the selection touches no word", () => {
    expect(snapRange(WORDS, 9, 10)).toBeNull();
    expect(snapRange(WORDS, 5, 5)).toBeNull();
  });

  it("accepts the ends in either order", () => {
    expect(snapRange(WORDS, 12, 7)).toEqual({ start: 6, end: 13 });
  });
});

describe("quoteOf", () => {
  it("cuts the text by code point", () => {
    expect(quoteOf(TEXT, 6, 13)).toBe("won\nthe");
    expect(quoteOf("Ré 😀 ok", 3, 4)).toBe("😀");
  });
});

describe("code point and UTF-16 offsets", () => {
  it("convert both ways around astral characters", () => {
    const t = "a😀b";
    expect(cpToUtf16(t, 2)).toBe(3);
    expect(utf16ToCp(t, 3)).toBe(2);
    expect(utf16ToCp(t, 1)).toBe(1);
  });
});

describe("segments", () => {
  it("splits the text where highlighted ranges start and end", () => {
    expect(
      segments(TEXT, [
        { id: 1, start: 0, end: 9 },
        { id: 2, start: 6, end: 13 },
      ]),
    ).toEqual([
      { text: "Bruno ", ids: [1] },
      { text: "won", ids: [1, 2] },
      { text: "\nthe", ids: [2] },
      { text: " belt", ids: [] },
    ]);
  });

  it("returns the whole text when nothing is highlighted", () => {
    expect(segments(TEXT, [])).toEqual([{ text: TEXT, ids: [] }]);
  });
});

describe("boxesFor", () => {
  it("lists the boxes of the words inside a range", () => {
    expect(boxesFor(WORDS, 6, 13)).toEqual([
      [70, 10, 100, 30],
      [10, 40, 40, 60],
    ]);
  });
});
