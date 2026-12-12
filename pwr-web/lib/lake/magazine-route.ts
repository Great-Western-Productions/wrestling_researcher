// Shared by the reader's page routes (Kaneo WBK-380).

import { lakeStoreFromEnv } from "@/lake/storage";
import { getSession } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { pageKey } from "@/lib/lake/magazines";
import { getOcrMagazine } from "@/lib/queries/magazines";

/** Streams one file of page `n` of a magazine's newest OCR layer. */
export async function streamPage(
  params: Promise<{ id: string; n: string }>,
  ext: "jpg" | "json",
): Promise<Response> {
  // Signed-in only, like /lake: the page scans are copyrighted.
  if (!(await getSession())) return new Response(null, { status: 401 });
  const { id, n } = await params;
  const oid = /^\d+$/.test(id) ? Number(id) : Number.NaN;
  const page = /^\d{1,4}$/.test(n) ? Number(n) : 0;
  if (!Number.isSafeInteger(oid) || page < 1) return new Response("Not found", { status: 404 });

  const magazine = await getOcrMagazine(db, oid);
  if (!magazine) return new Response("Not found", { status: 404 });
  const store = lakeStoreFromEnv();
  if (!store) return new Response("Lake storage is not configured", { status: 503 });

  const obj = await store.stream(magazine.layerBucket, pageKey(magazine.layerKey, page, ext));
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": ext === "jpg" ? "image/jpeg" : "application/json",
    // A layer's prefix never changes once written; a new run gets a new prefix.
    "Cache-Control": "private, max-age=86400",
  });
  if (obj.contentLength !== null) headers.set("Content-Length", String(obj.contentLength));
  return new Response(obj.body, { headers });
}
