import Link from "next/link";
import { notFound } from "next/navigation";
import { formatTime } from "@/lake/matches";
import { db } from "@/lib/db/client";
import { getVideo } from "@/lib/queries/videos";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/**
 * One official video. Playback uses the first source the row has: the web
 * copy in pw-curated, else a link to the original. A self-hosted video
 * service would be one more source here.
 */
export default async function VideoDetail({ params }: Props) {
  const { id } = await params;
  const vid = Number.parseInt(id, 10);
  if (!Number.isFinite(vid)) notFound();
  const v = await getVideo(db, vid);
  if (!v) notFound();

  return (
    <>
      <h1>{v.title}</h1>
      <p className="subtitle">
        {[v.kind?.replace("_", " "), v.video_date, v.duration_s ? formatTime(v.duration_s) : null]
          .filter(Boolean)
          .join(" · ")}
      </p>

      {v.web_key ? (
        // biome-ignore lint/a11y/useMediaCaption: archival footage has no caption track
        <video
          src={`/video/${v.id}/web`}
          controls
          preload="metadata"
          style={{ width: "100%", maxWidth: "960px", background: "#000" }}
        />
      ) : v.original_url ? (
        <p>
          <a href={v.original_url} target="_blank" rel="noreferrer">
            Watch the original
          </a>
          {v.original_channel && <> on {v.original_channel}</>}
          {v.original_online === false && <span className="dim"> (no longer online)</span>}
        </p>
      ) : (
        <p className="dim">No playable copy yet.</p>
      )}

      <dl className="kv">
        <dt>Promotion</dt>
        <dd>
          {v.territory_id ? (
            <Link href={`/territory/${v.territory_id}`}>{v.territory_name}</Link>
          ) : (
            <span className="dim">—</span>
          )}
        </dd>
        <dt>Date</dt>
        <dd>
          {v.video_date ?? <span className="dim">—</span>}
          {v.video_date_precision && v.video_date_precision !== "day" && (
            <span className="dim small"> (to the {v.video_date_precision})</span>
          )}
        </dd>
        <dt>Wrestlers</dt>
        <dd>
          {v.wrestlers.length > 0 ? (
            v.wrestlers.map((w, i) => (
              <span key={w.id}>
                {i > 0 && ", "}
                <Link href={`/wrestler/${w.id}`}>{w.name}</Link>
              </span>
            ))
          ) : (
            <span className="dim">—</span>
          )}
        </dd>
        {v.web_key && v.original_url && (
          <>
            <dt>Original</dt>
            <dd>
              <a href={v.original_url} target="_blank" rel="noreferrer">
                {v.original_channel ?? v.original_url}
              </a>
            </dd>
          </>
        )}
      </dl>
    </>
  );
}
