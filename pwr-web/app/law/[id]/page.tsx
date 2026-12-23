import Link from "next/link";
import { notFound } from "next/navigation";
import { LawStatus } from "@/components/laws/LawStatus";
import { PlainText } from "@/components/laws/PlainText";
import { db } from "@/lib/db/client";
import { getLawById, LAW_KIND_LABELS } from "@/lib/queries/state-laws";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export default async function LawDetail({ params }: Props) {
  const { id } = await params;
  const lid = Number.parseInt(id, 10);
  if (!Number.isFinite(lid)) notFound();

  const l = await getLawById(db, lid);
  if (!l) notFound();

  const fields: Array<[string, string | null]> = [
    ["Citation", l.citation],
    ["Title", l.title_text],
    ["Effective", l.effective_text],
    ["Repeal", l.repeal_text],
    ["Source", l.source_text],
    ["Disagreement", l.disagreement],
  ];

  return (
    <>
      <p className="breadcrumbs">
        <Link href={`/laws/${l.state_slug}`}>&laquo; {l.state_name}</Link>
      </p>

      <article className="book-detail">
        <h1>{l.short_name}</h1>
        <p className="subtitle">
          {l.state_name}
          {(l.year_label ?? l.year_from) ? `, ${l.year_label ?? l.year_from}` : ""}
        </p>

        <table className="meta-table">
          <tbody>
            <tr>
              <th>Kind</th>
              <td>{LAW_KIND_LABELS[l.kind] ?? l.kind}</td>
            </tr>
            <tr>
              <th>Status</th>
              <td>
                <LawStatus status={l.status} />
                {l.status_note && <PlainText text={l.status_note} />}
              </td>
            </tr>
            {fields.map(
              ([label, value]) =>
                value && (
                  <tr key={label}>
                    <th>{label}</th>
                    <td>
                      <PlainText text={value} />
                    </td>
                  </tr>
                ),
            )}
          </tbody>
        </table>

        {l.provisions && (
          <div className="synopsis">
            <h2>Provisions</h2>
            <PlainText text={l.provisions} />
          </div>
        )}
        {l.body && (
          <div className="synopsis">
            <h2>{l.kind === "case" || l.kind === "opinion" ? "Summary" : "Notes"}</h2>
            <PlainText text={l.body} />
          </div>
        )}
      </article>
    </>
  );
}
