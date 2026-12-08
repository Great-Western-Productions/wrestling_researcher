import { sql } from "drizzle-orm";
import { lakeStoreFromEnv } from "@/lake/storage";
import { db } from "@/lib/db/client";

/**
 * A video's web copy from pw-curated, with Range support so the player can
 * seek. Reads need no login, as for other dataset reads.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const vid = Number.parseInt(id, 10);
  if (!Number.isFinite(vid)) return new Response("Not found", { status: 404 });

  const rows = await db.execute<{ web_bucket: string | null; web_key: string | null }>(
    sql`SELECT web_bucket, web_key FROM videos WHERE id = ${vid}`,
  );
  const row = rows[0];
  if (!row?.web_bucket || !row.web_key) return new Response("Not found", { status: 404 });
  const store = lakeStoreFromEnv();
  if (!store) return new Response("Lake storage is not configured", { status: 503 });

  const range = req.headers.get("range");
  const obj = await store.stream(row.web_bucket, row.web_key, range);
  if (!obj) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "Content-Type": obj.contentType ?? "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
  });
  if (obj.contentLength !== null) headers.set("Content-Length", String(obj.contentLength));
  if (obj.contentRange) headers.set("Content-Range", obj.contentRange);
  return new Response(obj.body, { status: obj.contentRange ? 206 : 200, headers });
}
