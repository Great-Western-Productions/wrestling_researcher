// What a pw-raw key says about its file, from the prefix layout in
// docs/design/datalake.md ("1. Raw").

export type SourceKind =
  | "youtube"
  | "drive"
  | "upload"
  | "web"
  | "scrape"
  | "publication"
  | "other";

export interface KeyFacts {
  sourceKind: SourceKind;
  sourceId: string | null;
  youtubeId: string | null;
  sourceUrl: string | null;
  sourceTitle: string | null;
  capturedAt: string | null;
  filedUnder: string | null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
// Drive downloads are named "<id> — <title>.<ext>" (an em dash between).
const DRIVE_NAME = /^([A-Za-z0-9_-]{11}) — (.+)\.[A-Za-z0-9]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function youtubeUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`;
}

function facts(sourceKind: SourceKind, extra: Partial<KeyFacts> = {}): KeyFacts {
  return {
    sourceKind,
    sourceId: null,
    youtubeId: null,
    sourceUrl: null,
    sourceTitle: null,
    capturedAt: null,
    filedUnder: null,
    ...extra,
  };
}

export function classifyKey(key: string): KeyFacts {
  const parts = key.split("/");
  const [prefix] = parts;
  const name = parts[parts.length - 1] ?? "";

  if (prefix === "youtube" && parts.length >= 3 && YOUTUBE_ID.test(parts[1])) {
    const id = parts[1];
    return facts("youtube", { sourceId: id, youtubeId: id, sourceUrl: youtubeUrl(id) });
  }

  if (prefix === "drive" && parts.length >= 3) {
    const filedUnder = parts.slice(1, -1).join("/");
    const m = DRIVE_NAME.exec(name);
    if (m) {
      return facts("drive", {
        sourceId: m[1],
        youtubeId: m[1],
        sourceUrl: youtubeUrl(m[1]),
        sourceTitle: m[2],
        filedUnder,
      });
    }
    return facts("drive", { filedUnder });
  }

  if (prefix === "publications" && parts.length >= 4) {
    return facts("publication", { sourceId: `${parts[1]}/${parts[2]}`, filedUnder: parts[1] });
  }

  if (prefix === "upload" && parts.length >= 3) {
    return facts("upload", { capturedAt: DATE.test(parts[1]) ? parts[1] : null });
  }

  if ((prefix === "web" || prefix === "scrape") && parts.length >= 4) {
    return facts(prefix, { sourceId: parts[1], capturedAt: DATE.test(parts[2]) ? parts[2] : null });
  }

  return facts("other");
}

export function isSidecar(key: string): boolean {
  const name = key.split("/").pop() ?? "";
  return (
    name.endsWith(".info.json") ||
    name === "info.json" ||
    name === "issue.json" ||
    name === "meta.json"
  );
}

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mkv: "video/x-matroska",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  ts: "video/mp2t",
  pdf: "application/pdf",
  json: "application/json",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  html: "text/html",
  htm: "text/html",
  md: "text/markdown",
  tsv: "text/tab-separated-values",
  csv: "text/csv",
  txt: "text/plain",
  vtt: "text/vtt",
};

function extension(key: string): string {
  const name = key.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function contentTypeFor(key: string): string {
  return TYPES[extension(key)] ?? "application/octet-stream";
}

export function mediaKindFor(key: string): "video" | "pdf" | null {
  const type = contentTypeFor(key);
  if (type.startsWith("video/")) return "video";
  if (type === "application/pdf") return "pdf";
  return null;
}
