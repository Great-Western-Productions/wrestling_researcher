// The probe functions against the real binaries, on files made here. Skipped
// where ffmpeg or poppler is not installed; the `lake` image has both.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { probePdf, probeVideo, thumbPdf, thumbVideo } from "@/lake/probe";

function has(bin: string): boolean {
  try {
    execFileSync("which", [bin], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const dir = mkdtempSync(path.join(tmpdir(), "pwr-probe-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!has("ffmpeg") || !has("ffprobe"))("video", () => {
  it("probes a clip and takes a thumbnail", async () => {
    const clip = path.join(dir, "clip.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=320x240:rate=10:duration=2",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      clip,
    ]);
    const facts = await probeVideo(clip);
    expect(facts).toMatchObject({ width: 320, height: 240, videoCodec: "h264", audioCodec: "aac" });
    expect(facts.durationS).toBeGreaterThan(1.5);

    const thumb = path.join(dir, "clip.jpg");
    await thumbVideo(clip, facts.durationS, thumb);
    expect(statSync(thumb).size).toBeGreaterThan(0);
  });
});

// A one-page PDF, written out by hand.
function onePagePdf(): string {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return body;
}

describe.skipIf(!has("pdfinfo") || !has("pdftoppm"))("pdf", () => {
  it("counts pages and renders the first one", async () => {
    const pdf = path.join(dir, "issue.pdf");
    writeFileSync(pdf, onePagePdf());
    expect(await probePdf(pdf)).toEqual({ pages: 1 });

    const thumb = path.join(dir, "issue.jpg");
    await thumbPdf(pdf, thumb);
    expect(statSync(thumb).size).toBeGreaterThan(0);
  });
});
