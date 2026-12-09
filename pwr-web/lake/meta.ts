// Metadata that arrives beside a file: yt-dlp's info.json and the magazine
// downloader's issue.json.

import { mediaKindFor } from "./keys";

export interface InfoFacts {
  youtubeId: string | null;
  sourceTitle: string | null;
  sourceChannel: string | null;
  sourcePublishedAt: string | null;
  sourceUrl: string | null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

export function fromInfoJson(info: Record<string, unknown>): InfoFacts {
  const date = str(info.upload_date);
  return {
    youtubeId: str(info.id),
    sourceTitle: str(info.title),
    sourceChannel: str(info.channel) ?? str(info.uploader),
    sourcePublishedAt:
      date && /^\d{8}$/.test(date)
        ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`
        : null,
    sourceUrl: str(info.webpage_url),
  };
}

export interface IssueFacts {
  sourceTitle: string | null;
  sourceId: string | null;
  pages: number | null;
}

export function fromIssueJson(issue: Record<string, unknown>): IssueFacts {
  const publication = str(issue.publication);
  const number = str(issue.issue);
  return {
    sourceTitle: str(issue.title),
    sourceId: publication && number ? `${publication}/${number}` : null,
    pages: typeof issue.pages === "number" ? issue.pages : null,
  };
}

/** The keys that may hold this file's metadata, most specific first. */
export function sidecarCandidates(key: string): string[] {
  const slash = key.lastIndexOf("/");
  const dir = slash < 0 ? "" : key.slice(0, slash + 1);
  const name = key.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const stem = dot < 0 ? name : name.slice(0, dot);
  const kind = mediaKindFor(key);
  if (kind === "video") return [`${dir}${stem}.info.json`, `${dir}info.json`];
  if (kind === "pdf") return [`${dir}issue.json`];
  return [];
}
