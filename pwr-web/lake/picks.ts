// The wrestlers picked on the /lake/<id> review form travel as repeated
// `wrestler` form values: `w:<id>` for a curated wrestler picked from the
// list, `n:<name>` for a name typed with no pick. The server resolves a
// typed name to a curated wrestler or a pending one when the review is saved.

export type WrestlerPick = { wrestlerId: number } | { name: string };

export function encodeWrestlerPick(p: WrestlerPick): string {
  return "wrestlerId" in p ? `w:${p.wrestlerId}` : `n:${p.name}`;
}

/** Reads the form values in order, dropping bad values and repeats. */
export function parseWrestlerPicks(values: string[]): WrestlerPick[] {
  const out: WrestlerPick[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    let pick: WrestlerPick | null = null;
    let key = "";
    if (v.startsWith("w:") && /^\d+$/.test(v.slice(2))) {
      const id = Number.parseInt(v.slice(2), 10);
      pick = { wrestlerId: id };
      key = `w:${id}`;
    } else if (v.startsWith("n:")) {
      const name = v.slice(2).trim().replace(/\s+/g, " ");
      if (name) {
        pick = { name };
        key = `n:${name.toLowerCase()}`;
      }
    }
    if (pick && !seen.has(key)) {
      seen.add(key);
      out.push(pick);
    }
  }
  return out;
}
