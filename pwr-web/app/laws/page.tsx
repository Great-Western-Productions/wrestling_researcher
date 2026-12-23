import Link from "next/link";
import { LawStatus } from "@/components/laws/LawStatus";
import { db } from "@/lib/db/client";
import { ifnull } from "@/lib/format";
import {
  LAW_KIND_LABELS,
  LAW_STATUS_LABELS,
  type LawFilters,
  listLaws,
  listStateCoverage,
} from "@/lib/queries/state-laws";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pickStr(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) return undefined;
  const t = s.trim();
  return t || undefined;
}
function pickInt(v: string | string[] | undefined): number | undefined {
  const s = pickStr(v);
  if (!s) return undefined;
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : undefined;
}

export default async function LawsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const filters: LawFilters = {
    state: pickStr(params.state),
    kind: pickStr(params.kind),
    status: pickStr(params.status),
    yearFrom: pickInt(params.from),
    yearTo: pickInt(params.to),
    q: pickStr(params.q),
  };

  const [states, laws] = await Promise.all([listStateCoverage(db), listLaws(db, filters)]);

  return (
    <>
      <h1>State Laws</h1>
      <p className="subtitle">
        Laws on professional wrestling, state by state: acts, commission rules, court cases and
        attorney general opinions, with the bodies that enforced them.
      </p>

      <section>
        <h2>States researched</h2>
        <table className="books">
          <thead>
            <tr>
              <th>State</th>
              <th>Years covered</th>
              <th>Entries</th>
              <th>Verified</th>
              <th>Regulators</th>
              <th>Sources</th>
            </tr>
          </thead>
          <tbody>
            {states.map((s) => (
              <tr key={s.state}>
                <td className="title">
                  <Link href={`/laws/${s.slug}`}>{s.name}</Link>
                </td>
                <td>{s.first_year ? `${s.first_year}–${s.last_year ?? ""}` : "—"}</td>
                <td>{s.law_count}</td>
                <td>{s.verified_count}</td>
                <td>{s.regulator_count}</td>
                <td>{s.source_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>All entries</h2>
        <form className="filters" action="/laws" method="get">
          <input
            type="text"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="Search name, citation or text"
          />
          <select name="state" defaultValue={filters.state ?? ""}>
            <option value="">All states</option>
            {states.map((s) => (
              <option key={s.state} value={s.state}>
                {s.name}
              </option>
            ))}
          </select>
          <select name="kind" defaultValue={filters.kind ?? ""}>
            <option value="">All kinds</option>
            {Object.entries(LAW_KIND_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={filters.status ?? ""}>
            <option value="">Any status</option>
            {Object.entries(LAW_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <input
            type="number"
            name="from"
            defaultValue={filters.yearFrom ?? ""}
            placeholder="From year"
          />
          <input
            type="number"
            name="to"
            defaultValue={filters.yearTo ?? ""}
            placeholder="To year"
          />
          <button type="submit">Filter</button>
          <a className="clear" href="/laws">
            Clear
          </a>
        </form>

        <p className="result-count">
          {laws.length} entr{laws.length !== 1 ? "ies" : "y"}
        </p>

        <table className="books laws-table">
          <thead>
            <tr>
              <th>Year</th>
              <th>State</th>
              <th>Entry</th>
              <th>Kind</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {laws.map((l) => (
              <tr key={l.id}>
                <td>{ifnull(l.year_label ?? l.year_from)}</td>
                <td>
                  <Link href={`/laws/${l.state_slug}`}>{l.state_name}</Link>
                </td>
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
      </section>
    </>
  );
}
