import Link from "next/link";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { listOcrMagazines } from "@/lib/queries/magazines";

export const dynamic = "force-dynamic";

export default async function MagazinesPage() {
  await requireSessionOrRedirect();
  const groups = await listOcrMagazines(db);
  const total = groups.reduce((n, g) => n + g.issues.length, 0);

  return (
    <>
      <h1>Magazines</h1>
      <p className="subtitle">
        Magazines from the lake with OCR text. Open an issue to read each page's scan beside its
        text.
      </p>
      <p className="result-count">
        {total} magazine{total !== 1 ? "s" : ""} in {groups.length} periodical
        {groups.length !== 1 ? "s" : ""}
      </p>
      <nav className="periodical-index">
        {groups.map((g) => (
          <a key={g.periodical} href={`#${g.periodical}`} className="btn-pill">
            {g.name} <span className="dim small">({g.issues.length})</span>
          </a>
        ))}
      </nav>

      {groups.map((g) => (
        <section key={g.periodical} id={g.periodical} className="periodical-group">
          <h2>{g.name}</h2>
          <table className="books">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Title</th>
                <th>Pages</th>
              </tr>
            </thead>
            <tbody>
              {g.issues.map((m) => (
                <tr key={m.id}>
                  <td>
                    <Link href={`/magazines/${m.id}`}>{m.issue ?? `#${m.id}`}</Link>
                  </td>
                  <td>{m.title}</td>
                  <td>{m.pages ?? <span className="dim">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
