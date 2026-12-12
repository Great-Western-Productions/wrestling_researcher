import { streamPage } from "@/lib/lake/magazine-route";

/** Page n's OCR JSON from pw-curated. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; n: string }> },
) {
  return streamPage(req, params, "json");
}
