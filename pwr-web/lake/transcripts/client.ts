// Timestamped transcripts from youtube-transcript.io
// (docs/design/scrubbing/architecture.md, "Video transcripts").
//
// POST /api/transcripts takes up to 50 YouTube ids and answers with one item
// per video, `{ id, tracks: [{ transcript: [{ text, start, dur }] }] }`, start
// and dur in seconds (often as strings). At most 5 requests in 10 seconds; a
// 429 carries Retry-After. The token is never logged.

import { normalize } from "@/lib/lake/text-layer";

const URL = "https://www.youtube-transcript.io/api/transcripts";
const BATCH = 50;
const WINDOW_MS = 10_000;
const PER_WINDOW = 5;
const MAX_429 = 5;

/** A transcript text layer: one line per caption segment. */
export interface TranscriptLayer {
  text: string;
  /** [start, end, t_start_s, t_end_s]: code points in `text`, seconds in the video. */
  segments: [number, number, number, number][];
}

export interface TranscriptEntry {
  text?: string;
  start?: string | number;
  dur?: string | number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  let out = s;
  // Captions arrive with "&amp;#39;" for an apostrophe: decode until stable.
  for (let i = 0; i < 3; i++) {
    const next = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n =
          e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

const seconds = (v: string | number | undefined) => {
  const n = typeof v === "number" ? v : Number.parseFloat(v ?? "");
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
};

export function toTranscriptLayer(entries: TranscriptEntry[]): TranscriptLayer {
  let text = "";
  let length = 0;
  const segments: TranscriptLayer["segments"] = [];
  for (const e of entries) {
    const line = normalize(
      decodeEntities(e.text ?? "")
        .replace(/\s+/g, " ")
        .trim(),
    );
    if (!line) continue;
    if (segments.length > 0) {
      text += "\n";
      length += 1;
    }
    const start = length;
    text += line;
    length += Array.from(line).length;
    const t0 = seconds(e.start);
    segments.push([start, length, t0, seconds(t0 + seconds(e.dur))]);
  }
  return { text, segments };
}

export interface TranscriptDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const realDeps: TranscriptDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
};

interface ServiceItem {
  id?: string;
  tracks?: { transcript?: TranscriptEntry[] }[];
}

/**
 * Transcripts for `ids`. A video the service answered with no tracks maps to
 * an empty layer; a video it left out of its answer is left out of the map.
 * `onBatch` gets each answered batch before the next is asked for, so a later
 * failure leaves the earlier batches with the caller.
 */
export async function fetchTranscripts(
  ids: string[],
  token: string,
  deps: TranscriptDeps = realDeps,
  onBatch?: (layers: Map<string, TranscriptLayer>) => Promise<void>,
): Promise<Map<string, TranscriptLayer>> {
  const out = new Map<string, TranscriptLayer>();
  const sent: number[] = [];

  async function throttle() {
    while (sent.length >= PER_WINDOW) {
      const wait = sent[sent.length - PER_WINDOW] + WINDOW_MS - deps.now();
      if (wait <= 0) break;
      await deps.sleep(wait);
    }
    sent.push(deps.now());
  }

  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    let res: Response;
    for (let tries = 0; ; tries++) {
      await throttle();
      res = await deps.fetch(URL, {
        method: "POST",
        headers: { Authorization: `Basic ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: batch }),
      });
      if (res.status !== 429 || tries >= MAX_429) break;
      const after = Number.parseFloat(res.headers.get("retry-after") ?? "");
      await deps.sleep((Number.isFinite(after) ? after : 10) * 1000);
    }
    if (!res.ok) throw new Error(`youtube-transcript.io answered ${res.status}`);
    const body = (await res.json()) as unknown;
    const items: ServiceItem[] = Array.isArray(body)
      ? body
      : Array.isArray((body as { data?: unknown })?.data)
        ? (body as { data: ServiceItem[] }).data
        : [];
    const answered = new Map<string, TranscriptLayer>();
    for (const item of items) {
      if (!item?.id || !batch.includes(item.id)) continue;
      answered.set(item.id, toTranscriptLayer(item.tracks?.[0]?.transcript ?? []));
    }
    for (const [id, layer] of answered) out.set(id, layer);
    await onBatch?.(answered);
  }
  return out;
}
