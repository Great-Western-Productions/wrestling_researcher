import { describe, expect, it } from "vitest";
import { hitsFor, type Loaded } from "@/lake/suggestions";

const loaded: Loaded<string> = { q: "graham", hits: ["Eddie Graham", "Luke Graham"] };

describe("hitsFor", () => {
  it("returns the hits loaded for the text in the field", () => {
    expect(hitsFor(loaded, "graham")).toEqual(["Eddie Graham", "Luke Graham"]);
    expect(hitsFor(loaded, "  graham ")).toEqual(["Eddie Graham", "Luke Graham"]);
  });

  it("returns nothing once the text no longer matches the loaded query", () => {
    expect(hitsFor(loaded, "Mad Dog Vachon")).toEqual([]);
    expect(hitsFor(loaded, "graha")).toEqual([]);
    expect(hitsFor(loaded, "")).toEqual([]);
  });

  it("returns nothing before any results load", () => {
    expect(hitsFor(null, "graham")).toEqual([]);
  });
});
