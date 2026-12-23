/**
 * Reads one state file from research/state_laws/ and returns the rows that go
 * into the state law tables. Used once, by scripts/generate-state-laws-migration.ts,
 * to load the states researched before the tables existed. Later research is
 * written to the database through the MCP `laws` namespace.
 *
 * The parser stops with an error on any section, table header or status it does
 * not know, so a file it cannot read in full never loads in part.
 */

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

export const LAW_KINDS = ["law", "rule", "city", "bill", "case", "opinion"] as const;
export type LawKind = (typeof LAW_KINDS)[number];

export const LAW_STATUSES = ["verified", "verified_in_part", "unverified"] as const;
export type LawStatus = (typeof LAW_STATUSES)[number];

export const NOTE_SECTIONS = [
  "overview",
  "regulators",
  "laws",
  "rules",
  "city",
  "bills",
  "cases",
  "open_question",
  "sources",
] as const;
export type NoteSection = (typeof NOTE_SECTIONS)[number];

export type ParsedLaw = {
  kind: LawKind;
  position: number;
  heading: string;
  year_label: string | null;
  year_from: number | null;
  year_to: number | null;
  short_name: string;
  citation: string | null;
  title_text: string | null;
  effective_text: string | null;
  provisions: string | null;
  source_text: string | null;
  status: LawStatus | null;
  status_note: string | null;
  disagreement: string | null;
  repeal_text: string | null;
  body: string | null;
};

export type ParsedRegulator = {
  position: number;
  body: string;
  years_text: string | null;
  from_year: number | null;
  to_year: number | null;
  parent_agency: string | null;
  reach: string | null;
  source_text: string | null;
};

export type ParsedSource = {
  position: number;
  ref: string;
  description: string | null;
  source_class: string | null;
  read_on: string | null;
  group_label: string | null;
};

export type ParsedNote = {
  section: NoteSection;
  position: number;
  heading: string | null;
  body: string;
};

export type ParsedState = {
  state: string;
  name: string;
  slug: string;
  title: string;
  first_year: number | null;
  last_year: number | null;
  researched_on: string | null;
  laws: ParsedLaw[];
  regulators: ParsedRegulator[];
  sources: ParsedSource[];
  notes: ParsedNote[];
};

type Segment = { level: number; text: string };
type Block =
  | { type: "h3"; title: string }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "bullet"; segments: Segment[] }
  | { type: "para"; text: string };

const YEAR = /\b(1[6-9]\d\d|20[0-2]\d)\b/g;

/** Strips the inline marks the files use, leaving plain text. */
export function plain(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:]|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\\\|/g, "|")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function years(text: string): number[] {
  return [...text.matchAll(YEAR)].map((m) => Number(m[1]));
}

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.slice(1, -1).map((c) => plain(c));
}

function tokenize(lines: string[], where: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let bullet: Segment[] | null = null;

  const flushPara = () => {
    if (para.length) blocks.push({ type: "para", text: plain(para.join(" ")) });
    para = [];
  };
  const flushBullet = () => {
    if (bullet) blocks.push({ type: "bullet", segments: bullet });
    bullet = null;
  };
  const flush = () => {
    flushPara();
    flushBullet();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) throw new Error(`${where}: code fence at line ${i + 1}`);

    if (line.trim() === "") {
      flushPara();
      if (bullet) {
        let j = i + 1;
        while (j < lines.length && (lines[j] ?? "").trim() === "") j++;
        if (!/^\s{2,}\S/.test(lines[j] ?? "")) flushBullet();
      }
      continue;
    }
    if (line.startsWith("### ")) {
      flush();
      blocks.push({ type: "h3", title: plain(line.slice(4)) });
      continue;
    }
    if (line.startsWith("|")) {
      flush();
      const header = splitRow(line);
      const sep = lines[i + 1] ?? "";
      if (!/^\|\s*:?-{3,}/.test(sep))
        throw new Error(`${where}: table without separator at line ${i + 1}`);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? "").startsWith("|")) {
        const cells = splitRow(lines[i] ?? "");
        if (cells.length !== header.length) {
          throw new Error(
            `${where}: table row with ${cells.length} cells under ${header.length} headers at line ${i + 1}`,
          );
        }
        rows.push(cells);
        i++;
      }
      i--;
      blocks.push({ type: "table", header, rows });
      continue;
    }
    const top = /^(?:- |\d+\. )(.*)$/.exec(line);
    if (top) {
      flush();
      bullet = [{ level: 0, text: top[1] ?? "" }];
      continue;
    }
    if (bullet && /^\s{2,}\S/.test(line)) {
      const nested = /^(\s+)(?:[-*] |\d+\. )(.*)$/.exec(line);
      if (nested) {
        bullet.push({ level: (nested[1] ?? "").length >= 4 ? 2 : 1, text: nested[2] ?? "" });
      } else {
        const last = bullet[bullet.length - 1];
        if (last) last.text += ` ${line.trim()}`;
      }
      continue;
    }
    flushBullet();
    para.push(line.replace(/^>\s?/, "").trim());
  }
  flush();
  return blocks;
}

/** A bullet as text: its own sentence first, nested bullets as lines below. */
function bulletText(segments: Segment[]): string {
  return segments
    .map((s, i) => {
      const t = plain(s.text);
      if (i === 0) return t;
      return s.level >= 2 ? `  ◦ ${t}` : `• ${t}`;
    })
    .filter((t) => t.trim() !== "")
    .join("\n");
}

/** Splits `**Label:** rest` or `**Label**: rest` off the front of a bullet. */
function labelled(segments: Segment[]): { label: string; text: string; sep: string } | null {
  const first = segments[0];
  if (!first) return null;
  const m = /^\*\*([^*]+?)\*\*([:.,]?)\s*([\s\S]*)$/.exec(first.text);
  if (!m) return null;
  const raw = (m[1] ?? "").trim();
  const inner = /[:.]$/.exec(raw)?.[0] ?? "";
  const label = raw.replace(/[:.]$/, "").trim();
  const rest: Segment[] = [{ level: 0, text: m[3] ?? "" }, ...segments.slice(1)];
  return { label, text: bulletText(rest), sep: inner || (m[2] ?? "") };
}

export function normalizeStatus(
  text: string,
  where: string,
): { status: LawStatus; note: string | null } {
  const t = plain(text);
  const lower = t.toLowerCase();
  if (lower.startsWith("unverified")) {
    return { status: "unverified", note: /^unverified\.?$/.test(lower) ? null : t };
  }
  if (lower.startsWith("verified")) {
    if (/^verified\.?$/.test(lower)) return { status: "verified", note: null };
    if (/^verified(\. two independent secondary sources\.?| \(two newspapers\))$/.test(lower)) {
      return { status: "verified", note: t };
    }
    return { status: "verified_in_part", note: t };
  }
  if (lower.includes("verified")) return { status: "verified_in_part", note: t };
  throw new Error(`${where}: status not understood: ${t.slice(0, 80)}`);
}

function append(cur: string | null, add: string): string {
  return cur ? `${cur}\n\n${add}` : add;
}

function emptyLaw(kind: LawKind, heading: string): ParsedLaw {
  return {
    kind,
    position: 0,
    heading,
    year_label: null,
    year_from: null,
    year_to: null,
    short_name: heading,
    citation: null,
    title_text: null,
    effective_text: null,
    provisions: null,
    source_text: null,
    status: null,
    status_note: null,
    disagreement: null,
    repeal_text: null,
    body: null,
  };
}

function headingYears(law: ParsedLaw) {
  const m = /^([^:]*\d{4}[^:]*):\s+(.+)$/.exec(law.heading);
  if (m && (m[1] ?? "").length <= 40) {
    law.year_label = (m[1] ?? "").trim();
    law.short_name = (m[2] ?? "").trim();
    const ys = years(law.year_label);
    law.year_from = ys[0] ?? null;
    law.year_to = ys[1] ?? null;
  }
}

function applyField(law: ParsedLaw, label: string, text: string, where: string) {
  const key = label.toLowerCase();
  if (key === "citation") law.citation = append(law.citation, text);
  else if (key === "effective") law.effective_text = append(law.effective_text, text);
  else if (key === "title" || key.startsWith("title of")) {
    law.title_text = append(law.title_text, key === "title" ? text : `${label}: ${text}`);
  } else if (key === "source") law.source_text = append(law.source_text, text);
  else if (key === "disagreement") law.disagreement = append(law.disagreement, text);
  else if (key === "repeal") law.repeal_text = append(law.repeal_text, text);
  else if (key === "status") {
    const s = normalizeStatus(text, where);
    law.status = s.status;
    law.status_note = s.note;
  } else if (key.startsWith("provisions")) {
    law.provisions = append(law.provisions, key === "provisions" ? text : `${label}: ${text}`);
  } else {
    law.body = append(law.body, `${label}: ${text}`);
  }
}

const SECTION_KIND: Record<string, { kind: LawKind; notes: NoteSection }> = {
  Laws: { kind: "law", notes: "laws" },
  "Commission rules": { kind: "rule", notes: "rules" },
  "Administrative rules": { kind: "rule", notes: "rules" },
  "Commission rules in force near the end of the period": { kind: "rule", notes: "rules" },
  "City regulation": { kind: "city", notes: "city" },
  "Bills that failed": { kind: "bill", notes: "bills" },
};

/** True for a vetoed, defeated or unpassed measure, by its heading or its Effective line. */
export function isFailedProposal(law: Pick<ParsedLaw, "heading" | "effective_text">): boolean {
  if (/\b(vetoed|defeated|rejected|failed|did not pass)\b/i.test(law.heading)) return true;
  return /^(never in force|none found in force)\b/i.test(law.effective_text ?? "");
}

function caseKind(name: string): LawKind | null {
  if (/attorney general|\bAGO\b|opinion|Att'y Gen|\bAG \d|OK AG/i.test(name)) return "opinion";
  if (/ v\. | ex rel\.? |^In re |prosecution/i.test(name)) return "case";
  return null;
}

export function parseStateFile(state: string, text: string): ParsedState {
  const name = STATE_NAMES[state];
  if (!name) throw new Error(`Unknown state code ${state}`);
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const titleLine = lines[0] ?? "";
  if (!titleLine.startsWith("# ")) throw new Error(`${state}: first line is not a title`);
  const title = plain(titleLine.slice(2));
  const titleYears = years(title);

  const out: ParsedState = {
    state,
    name,
    slug: name.toLowerCase().replace(/ /g, "-"),
    title,
    first_year: titleYears[0] ?? null,
    last_year: titleYears[1] ?? null,
    researched_on: null,
    laws: [],
    regulators: [],
    sources: [],
    notes: [],
  };

  const sections: Array<{ name: string; lines: string[] }> = [{ name: "", lines: [] }];
  for (const line of lines.slice(1)) {
    if (line.startsWith("## ")) sections.push({ name: line.slice(3).trim(), lines: [] });
    else sections[sections.length - 1]?.lines.push(line);
  }

  const note = (section: NoteSection, heading: string | null, body: string) => {
    if (body.trim() === "") return;
    out.notes.push({ section, position: out.notes.length + 1, heading, body });
  };
  const addLaw = (law: ParsedLaw) => {
    law.position = out.laws.length + 1;
    out.laws.push(law);
  };

  for (const section of sections) {
    const where = `${state} "${section.name || "preamble"}"`;
    const blocks = tokenize(section.lines, where);

    if (section.name === "") {
      for (const b of blocks) {
        if (b.type === "para") {
          const m = /Researched (\d{4}-\d{2}-\d{2})/.exec(b.text);
          if (m && !out.researched_on) out.researched_on = m[1] ?? null;
          note("overview", null, b.text);
        } else if (b.type === "bullet") note("overview", null, bulletText(b.segments));
        else throw new Error(`${where}: unexpected ${b.type}`);
      }
      continue;
    }

    if (section.name === "Timeline") {
      // The timeline restates the entries under Laws in one line each. The site
      // builds its timeline from the law rows, so these rows are not loaded.
      for (const b of blocks) {
        if (b.type === "table") {
          const h = b.header.join("|");
          if (h !== "Year|Law|Change|Status" && h !== "Year|Event|Citation") {
            throw new Error(`${where}: unknown timeline header ${h}`);
          }
        } else if (b.type === "para") note("overview", "Timeline", b.text);
        else throw new Error(`${where}: unexpected ${b.type}`);
      }
      continue;
    }

    if (section.name === "Regulators") {
      for (const b of blocks) {
        if (b.type === "table") {
          const h = b.header.join("|");
          if (
            h === "Body|Years|Parent agency|Source" ||
            h === "Body|Years|Reach over wrestling|Authority"
          ) {
            const oklahoma = b.header[2] === "Reach over wrestling";
            for (const r of b.rows) {
              const ys = years(r[1] ?? "");
              const openStart = /^(to|until|through|before)\b/i.test(r[1] ?? "");
              out.regulators.push({
                position: out.regulators.length + 1,
                body: r[0] ?? "",
                years_text: r[1] || null,
                from_year: openStart ? null : (ys[0] ?? null),
                to_year: openStart ? (ys[0] ?? null) : (ys[1] ?? null),
                parent_agency: oklahoma ? null : r[2] || null,
                reach: oklahoma ? r[2] || null : null,
                source_text: r[3] || null,
              });
            }
          } else if (h === "Person|Title|Date of the source|Source") {
            for (const r of b.rows) {
              note(
                "regulators",
                `Office holder: ${r[0]}`,
                `Title: ${r[1]}\nDate of the source: ${r[2]}\nSource: ${r[3]}`,
              );
            }
          } else throw new Error(`${where}: unknown regulators header ${h}`);
        } else if (b.type === "para") note("regulators", null, b.text);
        else if (b.type === "bullet") note("regulators", null, bulletText(b.segments));
        else throw new Error(`${where}: unexpected heading ${b.title}`);
      }
      continue;
    }

    const lawSection = SECTION_KIND[section.name];
    if (lawSection) {
      let cur: ParsedLaw | null = null;
      for (const b of blocks) {
        if (b.type === "h3") {
          cur = emptyLaw(lawSection.kind, b.title);
          headingYears(cur);
          if (cur.year_from === null) cur.year_from = years(cur.heading)[0] ?? null;
          addLaw(cur);
        } else if (b.type === "bullet") {
          const f = labelled(b.segments);
          if (cur && f && f.sep !== ",")
            applyField(cur, f.label, f.text, `${where} ${cur.heading}`);
          else if (cur) cur.body = append(cur.body, bulletText(b.segments));
          else note(lawSection.notes, null, bulletText(b.segments));
        } else if (b.type === "para") {
          if (cur) cur.body = append(cur.body, b.text);
          else note(lawSection.notes, null, b.text);
        } else {
          const rows = b.rows.map((r) => r.map((c, i) => `${b.header[i]}: ${c}`).join("\n"));
          if (cur) cur.body = append(cur.body, rows.join("\n\n"));
          else for (const r of rows) note(lawSection.notes, null, r);
        }
      }
      continue;
    }

    if (section.name === "Court cases and attorney general opinions") {
      let cur: ParsedLaw | null = null;
      let curNote: string | null = null;
      const finishYear = (law: ParsedLaw) => {
        if (law.year_from === null) {
          law.year_from =
            years(law.heading)[0] ??
            years((law.body ?? law.provisions ?? "").slice(0, 300))[0] ??
            null;
        }
      };
      for (const b of blocks) {
        if (b.type === "h3") {
          if (cur) finishYear(cur);
          const kind = caseKind(b.title);
          if (kind) {
            cur = emptyLaw(kind, b.title);
            curNote = null;
            addLaw(cur);
          } else {
            cur = null;
            curNote = b.title;
          }
        } else if (b.type === "bullet") {
          const f = labelled(b.segments);
          if (cur && f) applyField(cur, f.label, f.text, `${where} ${cur.heading}`);
          else if (cur) cur.body = append(cur.body, bulletText(b.segments));
          else if (f && !curNote && caseKind(f.label)) {
            const law = emptyLaw(caseKind(f.label) ?? "case", f.label);
            law.body = f.text.replace(/^[,.]\s*/, "");
            finishYear(law);
            addLaw(law);
          } else if (f) note("cases", curNote ?? f.label, f.text);
          else note("cases", curNote, bulletText(b.segments));
        } else if (b.type === "para") {
          if (cur) cur.body = append(cur.body, b.text);
          else note("cases", curNote, b.text);
        } else {
          const h = b.header;
          const col = (r: string[], n: string) => {
            const i = h.indexOf(n);
            return i >= 0 ? r[i] || null : null;
          };
          if (!h.includes("Holding") || !h.includes("Date")) {
            throw new Error(`${where}: unknown table header ${h.join("|")}`);
          }
          for (const r of b.rows) {
            const opinion = col(r, "Opinion");
            const date = col(r, "Date") ?? "";
            const law = emptyLaw(
              "opinion",
              opinion
                ? `Attorney general opinion ${opinion}`
                : `Attorney general opinion of ${date}`,
            );
            law.effective_text = date || null;
            law.year_from = years(date)[0] ?? null;
            const to = col(r, "To");
            law.body = `${to ? `To: ${to}\n\n` : ""}${col(r, "Holding") ?? ""}`;
            law.source_text = col(r, "Source");
            const st = col(r, "Status");
            if (st) {
              const s = normalizeStatus(st, `${where} ${law.heading}`);
              law.status = s.status;
              law.status_note = s.note;
            }
            addLaw(law);
          }
        }
      }
      if (cur) finishYear(cur);
      continue;
    }

    if (section.name === "Open questions") {
      let heading: string | null = null;
      for (const b of blocks) {
        if (b.type === "h3") heading = b.title;
        else if (b.type === "bullet") note("open_question", heading, bulletText(b.segments));
        else if (b.type === "para") note("open_question", heading, b.text);
        else throw new Error(`${where}: unexpected table`);
      }
      continue;
    }

    if (section.name === "Sources consulted") {
      let group: string | null = null;
      for (const b of blocks) {
        if (b.type === "h3") group = b.title;
        else if (b.type === "table") {
          const h = b.header.join("|");
          if (h === "URL|What it is|Class|Read on") {
            for (const r of b.rows) {
              out.sources.push({
                position: out.sources.length + 1,
                ref: r[0] ?? "",
                description: r[1] || null,
                source_class: r[2] || null,
                read_on: r[3] || null,
                group_label: group,
              });
            }
          } else if (h === "Source|Result" || h === "URL|Result") {
            for (const r of b.rows) {
              out.sources.push({
                position: out.sources.length + 1,
                ref: r[0] ?? "",
                description: r[1] || null,
                source_class: null,
                read_on: null,
                group_label: group ?? "Not reached",
              });
            }
          } else throw new Error(`${where}: unknown sources header ${h}`);
        } else if (b.type === "para") note("sources", group, b.text);
        else note("sources", group, bulletText(b.segments));
      }
      continue;
    }

    throw new Error(`${state}: unknown section "${section.name}"`);
  }

  // A proposal that never took effect is a failed bill wherever the file put
  // it. Several states list vetoed and defeated measures under Laws.
  for (const law of out.laws) {
    if (law.kind === "law" && isFailedProposal(law)) law.kind = "bill";
  }

  const seen = new Set<string>();
  for (const law of out.laws) {
    if (seen.has(`${law.kind}|${law.heading}`) && law.year_from !== null) {
      law.heading = `${law.heading} (${law.year_from})`;
      law.short_name = law.heading;
    }
    const key = `${law.kind}|${law.heading}`;
    if (seen.has(key)) throw new Error(`${state}: two entries share the heading "${law.heading}"`);
    seen.add(key);
  }
  return out;
}
