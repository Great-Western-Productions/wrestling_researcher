import { LAW_STATUS_LABELS } from "@/lib/queries/state-laws";

export function LawStatus({ status }: { status: string | null }) {
  if (!status) return <span className="dim">—</span>;
  return <span className={`tag law-${status}`}>{LAW_STATUS_LABELS[status] ?? status}</span>;
}
