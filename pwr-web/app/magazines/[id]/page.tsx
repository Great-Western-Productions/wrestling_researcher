import Link from "next/link";
import { notFound } from "next/navigation";
import { FactHighlighter } from "@/components/magazines/FactHighlighter";
import { lakeStoreFromEnv } from "@/lake/storage";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { listFacts } from "@/lib/db-ops/facts";
import { boxesFor } from "@/lib/lake/facts";
import { countPages, layerStamp, readPage } from "@/lib/lake/magazines";
import { getOcrMagazine } from "@/lib/queries/magazines";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function MagazineReaderPage({ params, searchParams }: Props) {
  await requireSessionOrRedirect();
  const { id } = await params;
  const oid = /^\d+$/.test(id) ? Number(id) : Number.NaN;
  if (!Number.isSafeInteger(oid)) notFound();
  const m = await getOcrMagazine(db, oid);
  if (!m) notFound();

  const back = (
    <p className="breadcrumbs">
      <Link href={`/magazines#${m.periodical}`}>&laquo; Magazines</Link>
    </p>
  );
  const heading = (
    <h1>
      {m.name}
      {m.issue && <>, {m.issue}</>}
    </h1>
  );
  const store = lakeStoreFromEnv();
  if (!store) {
    return (
      <>
        {back}
        {heading}
        <p>Lake storage is not configured.</p>
      </>
    );
  }

  const pages = await countPages(store, m.layerBucket, m.layerKey);
  const sp = await searchParams;
  const asked = Number.parseInt(String(Array.isArray(sp.page) ? sp.page[0] : (sp.page ?? "1")), 10);
  const n = Math.min(Math.max(1, Number.isFinite(asked) ? asked : 1), Math.max(1, pages));
  const page = pages > 0 ? await readPage(store, m.layerBucket, m.layerKey, n) : null;
  const href = (p: number) => `/magazines/${m.id}?page=${p}`;
  const facts = page ? await listFacts(db, m.id, n) : [];
  // Ranges count into the layer they were read from, so only this layer's facts are drawn.
  const drawn = facts.filter((f) => f.layerId === m.layerId);
  const error = typeof sp.error === "string" ? sp.error : null;

  return (
    <>
      {back}
      {heading}
      <p className="subtitle">{m.title}</p>

      <div className="reader-nav">
        {n > 1 ? (
          <Link href={href(n - 1)}>&laquo; Prev</Link>
        ) : (
          <span className="dim">&laquo; Prev</span>
        )}
        <span>
          Page {n} of {pages}
        </span>
        {n < pages ? (
          <Link href={href(n + 1)}>Next &raquo;</Link>
        ) : (
          <span className="dim">Next &raquo;</span>
        )}
        <form action={`/magazines/${m.id}`} method="get" className="reader-jump">
          <label>
            Go to page <input type="number" name="page" min={1} max={pages} defaultValue={n} />
          </label>
          <button type="submit">Go</button>
        </form>
      </div>

      {!page ? (
        <p>This magazine's OCR layer has no page {n}.</p>
      ) : (
        <div className="reader">
          <div className="reader-scan">
            {page.unreadable ? (
              <p className="dim">No scan: the page could not be rendered.</p>
            ) : (
              <div className="scan-frame">
                {/* biome-ignore lint/performance/noImgElement: the scan comes from a route handler, not the image optimizer */}
                <img
                  src={`/magazines/${m.id}/pages/${n}/jpg?layer=${layerStamp(m.layerKey)}`}
                  alt={`Page ${n}`}
                />
                {page.width > 0 &&
                  page.height > 0 &&
                  drawn.flatMap((f) =>
                    boxesFor(page.words, f.start, f.end).map(([x0, y0, x1, y1]) => (
                      <span
                        key={`${f.id}-${x0}-${y0}`}
                        className="scan-mark"
                        style={{
                          left: `${(x0 / page.width) * 100}%`,
                          top: `${(y0 / page.height) * 100}%`,
                          width: `${((x1 - x0) / page.width) * 100}%`,
                          height: `${((y1 - y0) / page.height) * 100}%`,
                        }}
                      />
                    )),
                  )}
              </div>
            )}
          </div>
          <div className="reader-text">
            {page.unreadable ? (
              <p>
                <strong>Unreadable page.</strong> {page.unreadable}
              </p>
            ) : page.text ? (
              <>
                <p className="dim">Select text to save it as a fact.</p>
                {error && <p className="error">{error}</p>}
                <FactHighlighter
                  objectId={m.id}
                  page={n}
                  text={page.text}
                  words={page.words}
                  facts={drawn.map((f) => ({ id: f.id, start: f.start, end: f.end }))}
                />
              </>
            ) : (
              <p className="dim">OCR found no text on this page.</p>
            )}
          </div>
        </div>
      )}

      {facts.length > 0 && (
        <section className="facts">
          <h2>Facts on this page</h2>
          <ul>
            {facts.map((f) => (
              <li key={f.id} id={`fact-${f.id}`}>
                <blockquote>{f.quote}</blockquote>
                {f.note && <p>{f.note}</p>}
                <p className="dim">
                  {f.savedBy ?? "Someone"}, {f.savedAt.toISOString().slice(0, 10)}
                  {f.layerId !== m.layerId && " (from an earlier OCR of this page)"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
