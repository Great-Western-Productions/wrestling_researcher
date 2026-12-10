import { getSession } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { searchTerritories, searchWrestlers } from "@/lib/queries/lake-pickers";

/**
 * Suggestions for the review form's pickers on /lake/<id>:
 * `?t=wrestler&q=...` or `?t=territory&q=...`. Signed-in only, like /lake.
 */
export async function GET(req: Request) {
  if (!(await getSession())) return new Response(null, { status: 401 });
  const params = new URL(req.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, 100);
  const t = params.get("t");
  if (t !== "wrestler" && t !== "territory") {
    return Response.json({ error: "t must be wrestler or territory" }, { status: 400 });
  }
  const hits = t === "wrestler" ? await searchWrestlers(db, q) : await searchTerritories(db, q);
  return Response.json(hits, { headers: { "Cache-Control": "private, no-store" } });
}
