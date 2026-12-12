import { streamPage } from "@/lib/lake/magazine-route";

/** Page n's display JPEG from pw-curated. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; n: string }> },
) {
  return streamPage(params, "jpg");
}
