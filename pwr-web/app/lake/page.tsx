import Link from "next/link";
import { formatTime } from "@/lake/matches";
import { quickReviewAction } from "@/lib/actions/lake";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { LAKE_KINDS } from "@/lib/db-ops/lake-reviews";
import { buildQueryString } from "@/lib/format";
import { type LakeDecisionFilter, type LakeFilters, listLakeVideos } from "@/lib/queries/lake";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pick(v: string | string[] | undefined): string | undefined {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s : undefined;
}

const DECISIONS: { value: LakeDecisionFilter | undefined; label: string }[] = [
  { value: "undecided", label: "Undecided" },
  { value: "keep", label: "Keep" },
  { value: "drop", label: "Drop" },
  { value: "not_wrestling", label: "Not wrestling" },
  { value: undefined, label: "All" },
];

const SOURCES = ["youtube", "drive", "upload", "web", "other"];

function decisionLabel(d: string | null): string {
  if (!d) return "undecided";
  return d === "not_wrestling" ? "not wrestling" : d;
}

export default async function LakePage({ searchParams }: { searchParams: SearchParams }) {
  await requireSessionOrRedirect();
  const params = await searchParams;
  const decisionRaw = pick(params.decision);
  const filters: LakeFilters = {
    q: pick(params.q),
    decision:
      decisionRaw === "all"
        ? undefined
        : ((DECISIONS.find((d) => d.value === decisionRaw)?.value ??
            "undecided") as LakeDecisionFilter),
    kind: pick(params.kind),
    channel: pick(params.channel),
    source: pick(params.source),
    duplicates: pick(params.duplicates) === "1",
    page: Number.parseInt(pick(params.page) ?? "1", 10) || 1,
  };
  const result = await listLakeVideos(db, filters);
  const base = {
    q: filters.q,
    decision: filters.decision ?? "all",
    kind: filters.kind,
    channel: filters.channel,
    source: filters.source,
    duplicates: filters.duplicates ? "1" : undefined,
  };
  const here = `/lake${buildQueryString({ ...base, page: result.page })}`;

  return (
    <>
      <h1>Lake</h1>
      <p className="subtitle">
        Videos captured in <code>pw-raw</code>. Mark each one keep, drop or not wrestling; open a
        video to correct what it is and enter match times. A drop deletes nothing until the{" "}
        <Link href="/lake/deletions">deletion list</Link> is approved.
      </p>

      <div style={{ display: "flex", gap: ".25rem", flexWrap: "wrap", marginBottom: ".75rem" }}>
        {DECISIONS.map((d) => {
          const value = d.value ?? "all";
          const active = (filters.decision ?? "all") === value;
          const count = d.value ? result.counts[d.value] : undefined;
          return (
            <Link
              key={value}
              href={`/lake${buildQueryString({ ...base, decision: value })}`}
              className={`btn-pill${active ? " active" : ""}`}
            >
              {d.label}
              {count !== undefined && <span className="dim small"> ({count})</span>}
            </Link>
          );
        })}
      </div>

      <form
        action="/lake"
        method="get"
        style={{
          display: "flex",
          gap: ".5rem",
          alignItems: "center",
          flexWrap: "wrap",
          marginBottom: "1rem",
        }}
      >
        <input type="hidden" name="decision" value={filters.decision ?? "all"} />
        <input
          type="text"
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Search title, channel or key…"
          style={{ flex: 1, minWidth: "16rem" }}
        />
        <select name="channel" defaultValue={filters.channel ?? ""}>
          <option value="">Any channel</option>
          {result.channels.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={filters.source ?? ""}>
          <option value="">Any source</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select name="kind" defaultValue={filters.kind ?? ""}>
          <option value="">Any kind</option>
          {LAKE_KINDS.map((k) => (
            <option key={k} value={k}>
              {k.replace("_", " ")}
            </option>
          ))}
        </select>
        <label className="small">
          <input type="checkbox" name="duplicates" value="1" defaultChecked={filters.duplicates} />{" "}
          show duplicates
        </label>
        <button type="submit">Filter</button>
        <Link className="clear" href="/lake">
          Clear
        </Link>
      </form>

      <p className="result-count">
        {result.total} video{result.total !== 1 ? "s" : ""}
      </p>

      <table className="books">
        <thead>
          <tr>
            <th></th>
            <th>Title</th>
            <th>Channel</th>
            <th>Length</th>
            <th>Source</th>
            <th>Decision</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.id}>
              <td className="thumb">
                {r.thumbnail_key ? (
                  // biome-ignore lint/performance/noImgElement: thumbnails come from a route handler, not the image optimizer
                  <img
                    className="thumb"
                    src={`/lake/thumb/${r.id}`}
                    alt=""
                    width={120}
                    loading="lazy"
                  />
                ) : (
                  <span className="dim small">no thumbnail</span>
                )}
              </td>
              <td className="title">
                <Link href={`/lake/${r.id}`}>{r.source_title ?? r.key.split("/").pop()}</Link>
                {r.duplicate_of && <div className="dim small">duplicate of #{r.duplicate_of}</div>}
                {r.duplicates.length > 0 && (
                  <div className="dim small">
                    also at{" "}
                    {r.duplicates.map((d, i) => (
                      <span key={d.id}>
                        {i > 0 && ", "}
                        <Link href={`/lake/${d.id}`}>{d.key}</Link>
                      </span>
                    ))}
                  </div>
                )}
                {r.source_available === false && <div className="dim small">gone from YouTube</div>}
              </td>
              <td>{r.source_channel ?? <span className="dim">—</span>}</td>
              <td>{r.duration_s ? formatTime(r.duration_s) : <span className="dim">—</span>}</td>
              <td>
                {r.source_kind}
                {r.filed_under && <div className="dim small">{r.filed_under}</div>}
              </td>
              <td>
                {decisionLabel(r.decision)}
                {r.kind ? (
                  <div className="dim small">{r.kind.replace("_", " ")}</div>
                ) : (
                  r.guessed_kind && (
                    <div className="dim small">guess: {r.guessed_kind.replace("_", " ")}</div>
                  )
                )}
              </td>
              <td>
                <form
                  action={quickReviewAction.bind(null, r.id)}
                  className="inline-merge"
                  style={{ display: "flex", gap: ".25rem", flexWrap: "nowrap" }}
                >
                  <input type="hidden" name="next" value={here} />
                  <button type="submit" name="decision" value="keep">
                    Keep
                  </button>
                  <button type="submit" name="decision" value="drop">
                    Drop
                  </button>
                  <button type="submit" name="decision" value="not_wrestling">
                    Not wrestling
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {result.pages > 1 && (
        <p className="pagination">
          {result.page > 1 && (
            <Link href={`/lake${buildQueryString({ ...base, page: result.page - 1 })}`}>
              &laquo; Prev
            </Link>
          )}{" "}
          Page {result.page} of {result.pages}{" "}
          {result.page < result.pages && (
            <Link href={`/lake${buildQueryString({ ...base, page: result.page + 1 })}`}>
              Next &raquo;
            </Link>
          )}
        </p>
      )}
    </>
  );
}
