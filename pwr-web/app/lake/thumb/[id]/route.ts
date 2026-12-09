import { sql } from "drizzle-orm";
import { lakeStoreFromEnv } from "@/lake/storage";
import { getSession } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";

const CURATED = process.env.PWR_LAKE_CURATED_BUCKET ?? "pw-curated";

/** A lake object's thumbnail from pw-curated. Signed-in only, like /lake. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return new Response(null, { status: 401 });
  const { id } = await params;
  const oid = Number.parseInt(id, 10);
  if (!Number.isFinite(oid)) return new Response("Not found", { status: 404 });
  const store = lakeStoreFromEnv();
  if (!store) return new Response("Lake storage is not configured", { status: 503 });

  const rows = await db.execute<{ thumbnail_key: string | null }>(
    sql`SELECT thumbnail_key FROM lake.objects WHERE id = ${oid}`,
  );
  const key = rows[0]?.thumbnail_key;
  if (!key) return new Response("Not found", { status: 404 });

  const bytes = await store.getBytes(CURATED, key);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
