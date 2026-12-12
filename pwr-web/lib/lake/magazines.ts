// The magazine reader (Kaneo WBK-380): pages of a PDF's OCR layer, written by
// lake/steps/magazine-text.ts as <prefix>/0001.json and <prefix>/0001.jpg.

import type { ObjectStore } from "@/lake/storage";

/** One page's JSON. An unreadable page has empty text and the reason. */
export interface MagazinePage {
  page: number;
  width: number;
  height: number;
  text: string;
  words: [number, number, number, number, number, number][];
  unreadable?: string;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The folder under `publications/`, or "other" for a PDF stored elsewhere. */
export function periodicalOf(key: string): string {
  const parts = key.split("/");
  return parts[0] === "publications" && parts.length > 2 ? parts[1] : "other";
}

/** "inside-wrestling" to "Inside Wrestling". */
export function periodicalName(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** "1969-05" to "May 1969"; a year or anything else stays as it is. */
export function issueLabel(issue: string | null): string | null {
  if (!issue) return null;
  const m = /^(\d{4})-(\d{2})/.exec(issue);
  const month = m ? Number(m[2]) : 0;
  return m && month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${m[1]}` : issue;
}

/** The last part of a layer prefix, e.g. "ocr-20261209T030405". */
export function layerStamp(prefix: string): string {
  return prefix.slice(prefix.lastIndexOf("/") + 1);
}

export function pageKey(prefix: string, page: number, ext: "json" | "jpg"): string {
  return `${prefix}/${String(page).padStart(4, "0")}.${ext}`;
}

/** Page `n`'s JSON, or null when the layer has no such page. */
export async function readPage(
  store: ObjectStore,
  bucket: string,
  prefix: string,
  n: number,
): Promise<MagazinePage | null> {
  const raw = await store.getText(bucket, pageKey(prefix, n, "json"));
  return raw === null ? null : (JSON.parse(raw) as MagazinePage);
}

/** How many pages the layer holds: one JSON per page, readable or not. */
export async function countPages(store: ObjectStore, bucket: string, prefix: string) {
  let count = 0;
  for await (const o of store.list(bucket, `${prefix}/`)) {
    if (/\/\d{4}\.json$/.test(o.key)) count++;
  }
  return count;
}
