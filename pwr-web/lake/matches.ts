// Match start and end times entered on the /lake review page, one per line:
// "12:30-19:45 Dick the Bruiser vs The Crusher".

export interface MatchTime {
  start_s: number;
  end_s: number;
  title: string;
}

/** Seconds from "h:mm:ss", "m:ss" or plain seconds; null when unreadable. */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.slice(1).some((n) => n > 59)) return null;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

const LINE = /^\s*([\d:]+)\s*-\s*([\d:]+)\s+(.+?)\s*$/;

export function parseMatchLines(text: string): { matches: MatchTime[]; errors: string[] } {
  const matches: MatchTime[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.trim() === "") return;
    const m = LINE.exec(line);
    const start = m ? parseTime(m[1]) : null;
    const end = m ? parseTime(m[2]) : null;
    if (!m || start === null || end === null) {
      errors.push(`Line ${i + 1}: expected "start-end title"`);
    } else if (end <= start) {
      errors.push(`Line ${i + 1}: the end is before the start`);
    } else {
      matches.push({ start_s: start, end_s: end, title: m[3] });
    }
  });
  return { matches, errors };
}

export function formatMatchLines(matches: MatchTime[]): string {
  return matches
    .map((m) => `${formatTime(m.start_s)}-${formatTime(m.end_s)} ${m.title}`)
    .join("\n");
}
