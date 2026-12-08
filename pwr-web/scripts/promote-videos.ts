#!/usr/bin/env tsx
/**
 * Promote kept lake videos into `videos` and `video_appearances`
 * (docs/design/datalake.md, stage 4). Run by hand; a dry run is the default.
 *
 *   pnpm tsx scripts/promote-videos.ts                     # print the plan, write nothing
 *   pnpm tsx scripts/promote-videos.ts --apply --by <email>
 *
 * The facts come from Josh's newest review on /lake. Every write is logged in
 * lake.promotions with the auth user given by --by.
 */
import { parseArgs } from "node:util";
import { findUserByEmail } from "@/lib/auth/users";
import { db, sql } from "@/lib/db/client";
import { type PromotionPlan, promoteKeptVideos } from "@/lib/db-ops/promote-videos";

function describe(p: PromotionPlan): string {
  const lines = [`#${p.objectId} ${p.action}${p.videoId ? ` video ${p.videoId}` : ""}: ${p.title}`];
  if (p.skipped) return `${lines[0]}\n    skipped: ${p.skipped}`;
  lines.push(
    `    kind ${p.kind ?? "-"}, date ${p.date ?? "-"}${p.datePrecision ? ` (${p.datePrecision})` : ""}, territory ${p.territoryId ?? "-"}, wrestlers [${p.wrestlerIds.join(", ")}]`,
  );
  if (p.badDate) lines.push(`    date not understood, left blank: ${p.badDate}`);
  if (p.unmatchedPromotion)
    lines.push(`    no territory matched, left blank: ${p.unmatchedPromotion}`);
  if (p.unmatchedWrestlers.length)
    lines.push(`    to pending_wrestlers: ${p.unmatchedWrestlers.join(", ")}`);
  if (p.ambiguousWrestlers.length)
    lines.push(`    several wrestlers match, left off: ${p.ambiguousWrestlers.join(", ")}`);
  return lines.join("\n");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { apply: { type: "boolean", default: false }, by: { type: "string" } },
  });
  try {
    let by: string | null = null;
    if (values.apply) {
      if (!values.by) throw new Error("--apply needs --by <email> for the promotion log");
      const user = await findUserByEmail(db, values.by);
      if (!user) throw new Error(`no auth user ${values.by}`);
      by = user.id;
    }
    const report = await promoteKeptVideos(db, { apply: Boolean(values.apply), by });
    for (const p of report.plans) console.log(describe(p));
    const skipped = report.plans.filter((p) => p.skipped).length;
    console.log(
      values.apply
        ? `${report.written} written, ${skipped} skipped.`
        : `${report.plans.length - skipped} to promote, ${skipped} skipped. Dry run: nothing written; add --apply --by <email>.`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
