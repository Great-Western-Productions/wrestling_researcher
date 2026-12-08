import { describe, expect, it } from "vitest";
import { formatTime, parseMatchLines, parseTime } from "@/lake/matches";

describe("parseTime", () => {
  it("reads h:mm:ss, mm:ss and seconds", () => {
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("12:30")).toBe(750);
    expect(parseTime("95")).toBe(95);
    expect(parseTime("12:3x")).toBeNull();
    expect(parseTime("1:75")).toBeNull();
  });
});

describe("formatTime", () => {
  it("writes h:mm:ss or m:ss", () => {
    expect(formatTime(3723)).toBe("1:02:03");
    expect(formatTime(750)).toBe("12:30");
  });
});

describe("parseMatchLines", () => {
  it("reads one match per line as start-end title", () => {
    expect(
      parseMatchLines(
        "12:30-19:45 Dick the Bruiser vs The Crusher\n\n1:02:00 - 1:10:15 Tag main event\n",
      ),
    ).toEqual({
      matches: [
        { start_s: 750, end_s: 1185, title: "Dick the Bruiser vs The Crusher" },
        { start_s: 3720, end_s: 4215, title: "Tag main event" },
      ],
      errors: [],
    });
  });

  it("reports lines it cannot read", () => {
    expect(parseMatchLines("19:45-12:30 backwards\nnonsense")).toEqual({
      matches: [],
      errors: ["Line 1: the end is before the start", 'Line 2: expected "start-end title"'],
    });
  });
});
