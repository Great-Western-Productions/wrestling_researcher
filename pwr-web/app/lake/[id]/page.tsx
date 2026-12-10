import Link from "next/link";
import { notFound } from "next/navigation";
import { PromotionPicker, type WrestlerChip, WrestlersPicker } from "@/components/lake/Pickers";
import { formatMatchLines, formatTime } from "@/lake/matches";
import { reviewAction } from "@/lib/actions/lake";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { LAKE_DECISIONS, LAKE_KINDS } from "@/lib/db-ops/lake-reviews";
import { getLakeObject } from "@/lib/queries/lake";
import { resolveTerritoryName, resolveWrestlerNames } from "@/lib/queries/lake-pickers";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function mb(bytes: number): string {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export default async function LakeObjectPage({ params, searchParams }: Props) {
  await requireSessionOrRedirect();
  const { id } = await params;
  const oid = Number.parseInt(id, 10);
  if (!Number.isFinite(oid)) notFound();
  const o = await getLakeObject(db, oid);
  if (!o) notFound();
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;

  const youtubeId =
    typeof o.raw_meta?.id === "string" && o.source_url?.includes("youtube.com")
      ? o.raw_meta.id
      : null;
  const embedId = youtubeId ?? o.source_url?.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1] ?? null;
  const web = o.derivatives.find((d) => d.purpose === "web");
  // Josh's last review wins; until there is one, the form starts from the machine guess.
  const g = o.review?.guessed ?? o.machine?.guessed ?? null;
  const kindDefault = o.review?.kind ?? o.machine?.kind ?? "";
  // Picks saved with the review come back as they were; names saved as text
  // (older reviews, the machine guess) are matched to the curated tables.
  const territory = o.review?.territory ?? (await resolveTerritoryName(db, g?.promotion));
  const promotionInitial = territory
    ? { id: territory.id, text: territory.name }
    : { id: null, text: g?.promotion ?? "" };
  const wrestlersInitial: WrestlerChip[] =
    o.review && o.review.wrestlers.length > 0
      ? o.review.wrestlers.map((w) => ({ wrestlerId: w.wrestlerId, name: w.name }))
      : await resolveWrestlerNames(db, g?.wrestlers ?? []);

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/lake">&laquo; Lake</Link>
      </p>
      <h1>{o.source_title ?? o.key.split("/").pop()}</h1>
      <p className="subtitle">
        {o.source_channel ?? "Unknown channel"} · {o.stage}
        {o.review && (
          <>
            {" "}
            · decided <strong>{o.review.decision.replace("_", " ")}</strong> on{" "}
            {o.review.decided_at.slice(0, 10)}
          </>
        )}
        {!o.review && o.machine && <> · not reviewed; the form starts from the machine guess</>}
      </p>

      {error && (
        <p className="flash flash-error">{error === "decision" ? "Pick a decision." : error}</p>
      )}

      <div style={{ margin: "1rem 0" }}>
        {web ? (
          <p className="dim small">Web copy: {web.key} (playback arrives with the Render step).</p>
        ) : embedId && o.source_available !== false ? (
          <iframe
            title="Original on YouTube"
            width="640"
            height="360"
            src={`https://www.youtube-nocookie.com/embed/${embedId}`}
            allow="encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : o.thumbnail_key ? (
          // biome-ignore lint/performance/noImgElement: thumbnails come from a route handler
          <img src={`/lake/thumb/${o.id}`} alt="" width={480} />
        ) : (
          <p className="dim">No preview yet.</p>
        )}
      </div>

      <dl className="kv">
        <dt>Key</dt>
        <dd>
          <code>{o.key}</code>
        </dd>
        <dt>Source</dt>
        <dd>
          {o.source_kind}
          {o.filed_under && <> · filed under {o.filed_under}</>}
          {o.source_url && (
            <>
              {" "}
              ·{" "}
              <a href={o.source_url} target="_blank" rel="noreferrer">
                original
              </a>
            </>
          )}
          {o.source_available === false && <> · gone from YouTube</>}
        </dd>
        <dt>Published</dt>
        <dd>{o.source_published_at ?? "—"}</dd>
        <dt>Length</dt>
        <dd>{o.duration_s ? formatTime(o.duration_s) : "—"}</dd>
        <dt>Picture</dt>
        <dd>
          {o.width && o.height ? `${o.width}×${o.height}` : "—"} · {o.video_codec ?? "?"} /{" "}
          {o.audio_codec ?? "?"}
        </dd>
        <dt>Size</dt>
        <dd>{mb(o.size_bytes)}</dd>
        <dt>SHA-256</dt>
        <dd>
          <code className="small">{o.sha256}</code>
        </dd>
        {o.duplicate_of && (
          <>
            <dt>Duplicate of</dt>
            <dd>
              <Link href={`/lake/${o.duplicate_of}`}>#{o.duplicate_of}</Link>
            </dd>
          </>
        )}
        {o.duplicates.length > 0 && (
          <>
            <dt>Duplicates</dt>
            <dd>
              {o.duplicates.map((d) => (
                <div key={d.id}>
                  <Link href={`/lake/${d.id}`}>#{d.id}</Link> <code className="small">{d.key}</code>
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>

      {typeof o.raw_meta?.description === "string" && o.raw_meta.description && (
        <details style={{ margin: "1rem 0" }}>
          <summary>Description</summary>
          <p style={{ whiteSpace: "pre-wrap" }}>{o.raw_meta.description}</p>
        </details>
      )}

      <h2>Review</h2>
      <form action={reviewAction.bind(null, o.id)} className="add-form">
        <fieldset style={{ border: 0, padding: 0, display: "flex", gap: "1rem" }}>
          {LAKE_DECISIONS.map((d) => (
            <label key={d}>
              <input
                type="radio"
                name="decision"
                value={d}
                defaultChecked={(o.review?.decision ?? "keep") === d}
              />{" "}
              {d.replace("_", " ")}
            </label>
          ))}
        </fieldset>
        <label>
          Kind
          <select name="kind" defaultValue={kindDefault}>
            <option value="">(not set)</option>
            {LAKE_KINDS.map((k) => (
              <option key={k} value={k}>
                {k.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <PromotionPicker initial={promotionInitial} />
        <label>
          Date
          <input
            type="text"
            name="date"
            defaultValue={g?.date ?? ""}
            placeholder="1975-03-14, 1975-03 or 1975"
          />
        </label>
        <WrestlersPicker initial={wrestlersInitial} />
        <label>
          Match times
          <textarea
            name="matches"
            rows={4}
            defaultValue={formatMatchLines(g?.matches ?? [])}
            placeholder={"12:30-19:45 Dick the Bruiser vs The Crusher"}
          />
        </label>
        <label>
          Notes
          <textarea name="notes" rows={3} defaultValue={o.review?.notes ?? ""} />
        </label>
        <button type="submit">Save review</button>
      </form>
    </>
  );
}
