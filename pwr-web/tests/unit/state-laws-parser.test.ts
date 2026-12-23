import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeStatus, parseStateFile, plain } from "@/lib/state-laws/parse";
import { buildMigration, loadStates } from "@/scripts/generate-state-laws-migration";

const FIXTURE = `# Washington: laws on pro wrestling, 1886 to 1990

Researched 2026-12-20. Every entry cites the page read.

## Timeline

| Year | Law | Change | Status |
|---|---|---|---|
| 1933 | Laws 1933, ch. 184 | Commission created. | verified |

## Regulators

| Body | Years | Parent agency | Source |
|---|---|---|---|
| State Athletic Commission | 1933 to May 19, 1981 | Independent commission | Laws 1933, ch. 184, s. 1 |
| None at state level | to 1933 | none | Laws 1909, ch. 249 |

## Laws

### 1933: State Athletic Commission act

- **Citation:** Laws 1933, ch. 184 (S.B. 72), pp. 759-770. First codified
  in chapter 67.08 RCW.
- **Effective:** not stated.
- **Provisions:**
  - Five percent tax on **gross** receipts.
  - No show "on Sunday".
- **Source:** https://example.org/1933c184.pdf (primary; pp. 759-770 read).
- **Status:** verified for the words quoted. The rest was not read.
- **Repeal:** by Laws 1993, ch. 278.

### 1976 to 1977: telecasts

- **Citation:** Laws 1975-76 2nd ex. sess., ch. 48.
- **Status:** unverified

## Court cases and attorney general opinions

- **State v. Hunter**, 208 Or 282 (Supreme Court, July 31, 1956). The court
  upheld the ban.
- **Search coverage:** no other case was found.

## Open questions

- When did the 1886 act take effect?

## Sources consulted

| URL | What it is | Class | Read on |
|---|---|---|---|
| https://example.org/1933c184.pdf | Session law | primary | 2026-12-20 |
`;

describe("parseStateFile", () => {
  const s = parseStateFile("WA", FIXTURE);

  it("reads the title, the years covered and the research date", () => {
    expect(s.name).toBe("Washington");
    expect(s.slug).toBe("washington");
    expect([s.first_year, s.last_year]).toEqual([1886, 1990]);
    expect(s.researched_on).toBe("2026-12-20");
  });

  it("splits a law heading into its years and name, and its bullets into fields", () => {
    const law = s.laws[0];
    expect(law?.kind).toBe("law");
    expect(law?.year_label).toBe("1933");
    expect(law?.year_from).toBe(1933);
    expect(law?.short_name).toBe("State Athletic Commission act");
    expect(law?.citation).toBe(
      "Laws 1933, ch. 184 (S.B. 72), pp. 759-770. First codified in chapter 67.08 RCW.",
    );
    expect(law?.provisions).toBe('• Five percent tax on gross receipts.\n• No show "on Sunday".');
    expect(law?.repeal_text).toBe("by Laws 1993, ch. 278.");
    expect(law?.status).toBe("verified_in_part");
    expect(law?.status_note).toBe("verified for the words quoted. The rest was not read.");
  });

  it("keeps a span of years", () => {
    expect(s.laws[1]?.year_from).toBe(1976);
    expect(s.laws[1]?.year_to).toBe(1977);
    expect(s.laws[1]?.status).toBe("unverified");
  });

  it("reads a bulleted court case as an entry and a remark as a note", () => {
    const hunter = s.laws.find((l) => l.kind === "case");
    expect(hunter?.heading).toBe("State v. Hunter");
    expect(hunter?.year_from).toBe(1956);
    expect(hunter?.body).toContain("upheld the ban");
    expect(s.notes.find((n) => n.section === "cases")?.heading).toBe("Search coverage");
  });

  it("reads regulators with the years their span names", () => {
    expect(s.regulators[0]).toMatchObject({ from_year: 1933, to_year: 1981 });
    expect(s.regulators[1]).toMatchObject({ from_year: null, to_year: 1933 });
  });

  it("reads sources and open questions", () => {
    expect(s.sources[0]).toMatchObject({ source_class: "primary", read_on: "2026-12-20" });
    expect(s.notes.filter((n) => n.section === "open_question")).toHaveLength(1);
  });

  it("refuses a section it does not know", () => {
    expect(() => parseStateFile("WA", `${FIXTURE}\n## Gossip\n\ntext\n`)).toThrow(
      /unknown section/,
    );
  });
});

describe("normalizeStatus and plain", () => {
  it("sorts a status into three values and keeps a qualifier", () => {
    expect(normalizeStatus("verified.", "t")).toEqual({ status: "verified", note: null });
    expect(normalizeStatus("unverified (digest).", "t").status).toBe("unverified");
    expect(normalizeStatus("fees verified; amending act unverified.", "t").status).toBe(
      "verified_in_part",
    );
    expect(() => normalizeStatus("unknown", "t")).toThrow();
  });

  it("strips inline marks", () => {
    expect(plain("a **bold** word and `code`")).toBe("a bold word and code");
  });
});

describe("the 17 researched states", () => {
  const dir = path.resolve(__dirname, "..", "..", "..", "research", "state_laws");
  const states = loadStates(dir);

  it("loads every state file", () => {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md");
    expect(states).toHaveLength(files.length);
  });

  it("loads one entry for every heading under Laws and Bills that failed, counted from the files", () => {
    for (const s of states) {
      const file = `${s.name.toLowerCase().replace(/ /g, "_")}.md`;
      let inLaws = false;
      let headings = 0;
      for (const line of fs.readFileSync(path.join(dir, file), "utf8").split("\n")) {
        if (line.startsWith("## ")) inLaws = line === "## Laws" || line === "## Bills that failed";
        else if (inLaws && line.startsWith("### ")) headings++;
      }
      expect(s.laws.filter((l) => l.kind === "law" || l.kind === "bill").length, s.name).toBe(
        headings,
      );
    }
  });

  it("files a vetoed, defeated or unpassed measure as a failed bill, wherever it sits", () => {
    const kindOf = (state: string, heading: string) =>
      states.find((s) => s.state === state)?.laws.find((l) => l.heading === heading)?.kind;
    expect(kindOf("NE", "1939 and 1941: failed transfer bills")).toBe("bill");
    expect(kindOf("NE", "1959: L.B. 687, vetoed return to the Department of Health")).toBe("bill");
    expect(kindOf("AZ", "1912: Senate Bill 40, vetoed")).toBe("bill");
    expect(kindOf("UT", "1988: bill to put wrestling under the commission")).toBe("bill");
    expect(kindOf("WY", "1986 and 1988: repeal bills (failed)")).toBe("bill");
    // Enacted, with two sections vetoed: still a law.
    expect(kindOf("WA", "1981: State Boxing Commission and the wrestling veto")).toBe("law");
    expect(kindOf("KS", "1921: boxing amendment (the Hasty bill)")).toBe("law");
  });

  it("gives every law a status and leaves no Markdown marks in any text", () => {
    for (const s of states) {
      for (const l of s.laws) {
        if (l.kind === "law" || l.kind === "bill")
          expect(l.status, `${s.name}: ${l.heading}`).not.toBeNull();
        for (const v of Object.values(l)) {
          if (typeof v === "string") expect(v, `${s.name}: ${l.heading}`).not.toMatch(/\*\*|^- /m);
        }
      }
      for (const n of s.notes) expect(n.body, s.name).not.toMatch(/\*\*|^- /m);
    }
  });

  it("matches the committed data migration", () => {
    const committed = fs.readFileSync(
      path.resolve(__dirname, "..", "..", "lib", "db", "migrations", "0016_state_laws_data.sql"),
      "utf8",
    );
    expect(buildMigration(states)).toBe(committed);
  });
});
