import type { ReactNode } from "react";

const URL = /(https?:\/\/[^\s<>"]+[^\s<>".,;:)\]])/g;

function linkify(text: string): ReactNode[] {
  return text.split(URL).map((part, i) =>
    i % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string never reorder
      <a key={i} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

type Group = { list: boolean; lines: Array<{ text: string; sub: boolean }> };

/**
 * Shows a text column from the state law tables: one paragraph a line, with
 * lines that start with a bullet mark gathered into a list and URLs linked.
 */
export function PlainText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const groups: Group[] = [];
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    const bullet = /^(\s*)[•◦]\s+(.*)$/.exec(raw);
    const last = groups[groups.length - 1];
    if (bullet) {
      const line = { text: bullet[2] ?? "", sub: (bullet[1] ?? "").length > 0 };
      if (last?.list) last.lines.push(line);
      else groups.push({ list: true, lines: [line] });
    } else {
      groups.push({ list: false, lines: [{ text: raw.trim(), sub: false }] });
    }
  }
  return (
    <div className="law-text">
      {groups.map((g, gi) =>
        g.list ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: groups of one fixed string never reorder
          <ul key={gi}>
            {g.lines.map((l, li) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed string never reorder
              <li key={li} className={l.sub ? "sub" : undefined}>
                {linkify(l.text)}
              </li>
            ))}
          </ul>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: groups of one fixed string never reorder
          <p key={gi}>{linkify(g.lines[0]?.text ?? "")}</p>
        ),
      )}
    </div>
  );
}
