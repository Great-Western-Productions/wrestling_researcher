import { describe, expect, it } from "vitest";
import { encodeWrestlerPick, parseWrestlerPicks } from "@/lake/picks";

describe("parseWrestlerPicks", () => {
  it("reads picked ids and typed names in order", () => {
    expect(parseWrestlerPicks(["w:12", "n:Luke Graham", "w:7"])).toEqual([
      { wrestlerId: 12 },
      { name: "Luke Graham" },
      { wrestlerId: 7 },
    ]);
  });

  it("drops blanks, bad ids, unknown prefixes and repeats", () => {
    expect(
      parseWrestlerPicks(["w:x", "w:", "n:  ", "z:3", "", "w:12", "w:12", "n:Bob", "n: bob "]),
    ).toEqual([{ wrestlerId: 12 }, { name: "Bob" }]);
  });

  it("round-trips through encodeWrestlerPick", () => {
    const picks = [{ wrestlerId: 3 }, { name: "Dick the Bruiser" }];
    expect(parseWrestlerPicks(picks.map(encodeWrestlerPick))).toEqual(picks);
  });
});
