import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STATE_NAMES } from "@/lib/state-laws/parse";
import {
  buildRemainingStatesMigration,
  loadRemainingStates,
  readState,
} from "@/scripts/generate-remaining-states-migration";
import { loadStates } from "@/scripts/generate-state-laws-migration";

const states = loadRemainingStates();

describe("the 33 remaining states", () => {
  it("completes the 50 with no state loaded twice", () => {
    const codes = [...loadStates(), ...states].map((s) => s.state).sort();
    expect(codes).toEqual(Object.keys(STATE_NAMES).sort());
  });

  it("numbers the entries of a state and names it from its code", () => {
    const ny = states.find((s) => s.state === "NY");
    expect(ny).toMatchObject({ name: "New York", slug: "new-york" });
    expect(ny?.laws.map((l) => l.position)).toEqual(ny?.laws.map((_, i) => i + 1));
  });

  it("says why wherever an entry is verified only in part", () => {
    for (const s of states) {
      for (const l of s.laws) {
        if (l.status === "verified_in_part")
          expect(l.status_note, `${s.name}: ${l.heading}`).toBeTruthy();
      }
    }
  });

  it("leaves no Markdown marks in any text", () => {
    for (const s of states) {
      for (const row of [...s.laws, ...s.regulators, ...s.sources, ...s.notes]) {
        for (const v of Object.values(row)) {
          if (typeof v === "string") expect(v, s.name).not.toMatch(/\*\*|`|^- /m);
        }
      }
    }
  });

  it("refuses a repeated heading, an unknown kind and a mislabelled file", () => {
    const law = { kind: "law", heading: "1920: act", status: "verified" };
    const file = (laws: object[], state = "NY") =>
      JSON.stringify({ state, laws, regulators: [], sources: [], notes: [] });
    expect(() => readState("NY", file([law, law]))).toThrow(/share this heading/);
    expect(() => readState("NY", file([{ ...law, kind: "rumor" }]))).toThrow(/unknown kind/);
    expect(() => readState("NY", file([law], "NJ"))).toThrow(/says it is NJ/);
  });

  it("counts only its own states in the closing check", () => {
    const sql = buildRemainingStatesMigration(states);
    expect(sql.match(/WHERE "state" IN \('AK', /g)).toHaveLength(5);
  });

  it("matches the committed migration", () => {
    const file = path.resolve(__dirname, "../../lib/db/migrations/0017_state_laws_remaining.sql");
    expect(buildRemainingStatesMigration(states)).toBe(fs.readFileSync(file, "utf8"));
  });
});
