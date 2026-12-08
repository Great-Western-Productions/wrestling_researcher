import { describe, expect, it } from "vitest";
import { guessDate, guessFromText, guessKind, type NameDictionary } from "@/lake/guess";

const dict: NameDictionary = {
  territories: [
    { name: "World Wrestling Association (Indianapolis)", alts: ["WWA"] },
    { name: "Championship Wrestling from Florida", alts: ["CWF"] },
  ],
  wrestlers: [
    { name: "Dick the Bruiser", alts: ["The Bruiser"] },
    { name: "The Crusher", alts: ["Crusher Lisowski"] },
    { name: "Dusty Rhodes", alts: [] },
    { name: "Ox", alts: [] },
  ],
};

describe("guessDate", () => {
  it("prefers the most precise date in the text", () => {
    expect(guessDate("WWA TV 1975-03-14 Indianapolis")).toBe("1975-03-14");
    expect(guessDate("Taped March 14, 1975")).toBe("1975-03-14");
    expect(guessDate("Florida, 3/14/1979")).toBe("1979-03-14");
    expect(guessDate("Championship Wrestling June 1979")).toBe("1979-06");
    expect(guessDate("Best of 1983 matches")).toBe("1983");
    expect(guessDate("Uploaded in 2014 by a fan")).toBeNull();
    expect(guessDate("No date")).toBeNull();
  });
});

describe("guessKind", () => {
  it("reads the kind from the title and length", () => {
    expect(guessKind("Bruiser vs Crusher", 900, true)).toBe("match");
    expect(guessKind("Bruiser vs. Crusher full TV", 3600, true)).toBe("full_show");
    expect(guessKind("Championship Wrestling episode 12", null, true)).toBe("full_show");
    expect(guessKind("Dusty Rhodes interview", 300, true)).toBe("interview");
    expect(guessKind("1984 Wrestling Buddies commercial", 30, true)).toBe("commercial");
    expect(guessKind("The Territories documentary", 5400, true)).toBe("documentary");
    expect(guessKind("My new book trailer", 120, false)).toBe("not_wrestling");
    expect(guessKind("Untitled", 120, true)).toBeNull();
  });
});

describe("guessFromText", () => {
  it("finds promotion, wrestlers, date and kind", () => {
    expect(
      guessFromText(
        {
          title: "WWA Wrestling: Dick the Bruiser & The Crusher vs Blackjacks (March 1975)",
          description: "From the Indianapolis TV taping.",
          durationS: 840,
        },
        dict,
      ),
    ).toEqual({
      kind: "match",
      promotion: "World Wrestling Association (Indianapolis)",
      date: "1975-03",
      wrestlers: ["Dick the Bruiser", "The Crusher"],
    });
  });

  it("does not match short names inside words or lowercase acronyms", () => {
    const g = guessFromText(
      { title: "Boxing in 1975, the cwf way", description: null, durationS: 600 },
      dict,
    );
    expect(g.promotion).toBeNull();
    expect(g.wrestlers).toEqual([]);
  });

  it("calls a video with no wrestling words and no names not wrestling", () => {
    expect(
      guessFromText({ title: "Book trailer", description: "Author reads", durationS: 90 }, dict)
        .kind,
    ).toBe("not_wrestling");
  });
});
