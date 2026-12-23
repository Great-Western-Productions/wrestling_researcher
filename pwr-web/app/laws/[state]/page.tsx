import Link from "next/link";
import { notFound } from "next/navigation";
import { LawStatus } from "@/components/laws/LawStatus";
import { PlainText } from "@/components/laws/PlainText";
import { db } from "@/lib/db/client";
import { ifnull } from "@/lib/format";
import {
  getStateLawDetail,
  LAW_KIND_LABELS,
  type StateLawNoteRow,
  type StateLawRow,
} from "@/lib/queries/state-laws";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ state: string }> };

function LawTable({ rows }: { rows: StateLawRow[] }) {
  return (
    <table className="books laws-table">
      <thead>
        <tr>
          <th>Year</th>
          <th>Entry</th>
          <th>Kind</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id}>
            <td>{ifnull(l.year_label ?? l.year_from)}</td>
            <td className="title">
              <Link href={`/law/${l.id}`}>{l.short_name}</Link>
              {l.citation && <div className="dim small">{l.citation.split("\n")[0]}</div>}
            </td>
            <td>{LAW_KIND_LABELS[l.kind] ?? l.kind}</td>
            <td>
              <LawStatus status={l.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Notes({ rows }: { rows: StateLawNoteRow[] }) {
  return (
    <>
      {rows.map((n) => (
        <div key={n.id}>
          {n.heading && <h3>{n.heading}</h3>}
          <PlainText text={n.body} />
        </div>
      ))}
    </>
  );
}

export default async function StateLawsPage({ params }: Props) {
  const { state } = await params;
  const detail = await getStateLawDetail(db, state);
  if (!detail) notFound();
  const { coverage: c, laws, regulators, sources, notes } = detail;

  const statutes = laws.filter((l) => l.kind !== "case" && l.kind !== "opinion");
  const rulings = laws.filter((l) => l.kind === "case" || l.kind === "opinion");
  const notesIn = (...sections: string[]) => notes.filter((n) => sections.includes(n.section));
  const questions = notesIn("open_question");

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/laws">&laquo; All states</Link>
      </p>

      <article className="book-detail">
        <h1>{c.name}</h1>
        {c.title && <p className="subtitle">{c.title}</p>}
        <table className="meta-table">
          <tbody>
            <tr>
              <th>Years covered</th>
              <td>{c.first_year ? `${c.first_year}–${c.last_year ?? ""}` : "—"}</td>
            </tr>
            <tr>
              <th>Entries</th>
              <td>
                {c.law_count}, of which {c.verified_count} verified
              </td>
            </tr>
            <tr>
              <th>Researched</th>
              <td>{ifnull(c.researched_on)}</td>
            </tr>
          </tbody>
        </table>
        <div className="synopsis">
          <Notes rows={notesIn("overview")} />
        </div>
      </article>

      <section>
        <h2>Regulators</h2>
        <table className="books laws-table">
          <thead>
            <tr>
              <th>Body</th>
              <th>Years</th>
              <th>Parent agency or reach</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {regulators.map((r) => (
              <tr key={r.id}>
                <td className="title">{r.body}</td>
                <td>{ifnull(r.years_text)}</td>
                <td>{ifnull(r.parent_agency ?? r.reach)}</td>
                <td className="small">{ifnull(r.source_text)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Notes rows={notesIn("regulators")} />
      </section>

      <section>
        <h2>
          {statutes.length} law{statutes.length !== 1 ? "s" : ""}, rules and bills
        </h2>
        <LawTable rows={statutes} />
        <Notes rows={notesIn("laws", "rules", "city", "bills")} />
      </section>

      {(rulings.length > 0 || notesIn("cases").length > 0) && (
        <section>
          <h2>Court cases and attorney general opinions</h2>
          {rulings.length > 0 && <LawTable rows={rulings} />}
          <Notes rows={notesIn("cases")} />
        </section>
      )}

      {questions.length > 0 && (
        <section>
          <h2>Open questions</h2>
          <ul>
            {questions.map((q) => (
              <li key={q.id}>
                {q.heading && <strong>{q.heading}: </strong>}
                {q.body}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>{sources.length} sources consulted</h2>
        <table className="books laws-table">
          <thead>
            <tr>
              <th>Source</th>
              <th>What it is</th>
              <th>Class</th>
              <th>Read on</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.id}>
                <td className="small">
                  <PlainText text={s.ref} />
                  {s.group_label && <div className="dim">{s.group_label}</div>}
                </td>
                <td>{ifnull(s.description)}</td>
                <td>{ifnull(s.source_class)}</td>
                <td>{ifnull(s.read_on)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Notes rows={notesIn("sources")} />
      </section>
    </>
  );
}
