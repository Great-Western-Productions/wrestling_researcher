import Link from "next/link";
import { notFound } from "next/navigation";
import { lakeStoreFromEnv } from "@/lake/storage";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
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
              // biome-ignore lint/performance/noImgElement: the scan comes from a route handler, not the image optimizer
              <img
                src={`/magazines/${m.id}/pages/${n}/jpg?layer=${layerStamp(m.layerKey)}`}
                alt={`Page ${n}`}
              />
            )}
          </div>
          <div className="reader-text">
            {page.unreadable ? (
              <p>
                <strong>Unreadable page.</strong> {page.unreadable}
              </p>
            ) : page.text ? (
              <div className="ocr-text">{page.text}</div>
            ) : (
              <p className="dim">OCR found no text on this page.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
