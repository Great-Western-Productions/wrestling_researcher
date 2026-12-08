import Link from "next/link";
import { requireSessionOrRedirect } from "@/lib/auth/require-session";
import { db } from "@/lib/db/client";
import { deletionList } from "@/lib/queries/lake";

export const dynamic = "force-dynamic";

export default async function LakeDeletionsPage() {
  await requireSessionOrRedirect();
  const rows = await deletionList(db);
  const total = rows.reduce((acc, r) => acc + r.size_bytes, 0);

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/lake">&laquo; Lake</Link>
      </p>
      <h1>Deletion list</h1>
      <p className="subtitle">
        Files whose latest decision is drop: {rows.length} file{rows.length !== 1 ? "s" : ""},{" "}
        {(total / 1024 ** 3).toFixed(2)} GB. Nothing is deleted from this page. The originals in
        Silo <code>pw-datalake</code>, <code>unprocessed</code> and the Drive stay where they are.
      </p>

      {rows.length > 0 && (
        <details style={{ margin: "1rem 0" }}>
          <summary>Keys as plain text (for rclone --files-from)</summary>
          <pre style={{ whiteSpace: "pre-wrap" }}>{rows.map((r) => r.key).join("\n")}</pre>
        </details>
      )}

      <table className="books">
        <thead>
          <tr>
            <th>Title</th>
            <th>Key</th>
            <th>Size</th>
            <th>Dropped</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="title">
                <Link href={`/lake/${r.id}`}>{r.source_title ?? r.key.split("/").pop()}</Link>
              </td>
              <td>
                <code className="small">{r.key}</code>
              </td>
              <td>{(r.size_bytes / 1024 ** 2).toFixed(1)} MB</td>
              <td>{r.decided_at.slice(0, 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
