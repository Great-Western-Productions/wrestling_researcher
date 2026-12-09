import { describe, expect, it } from "vitest";
import { classifyKey, contentTypeFor, isSidecar, mediaKindFor } from "@/lake/keys";

describe("classifyKey", () => {
  it("reads a YouTube download", () => {
    expect(classifyKey("youtube/-GpOMmfS7Q4/-GpOMmfS7Q4.mkv")).toMatchObject({
      sourceKind: "youtube",
      sourceId: "-GpOMmfS7Q4",
      youtubeId: "-GpOMmfS7Q4",
      sourceUrl: "https://www.youtube.com/watch?v=-GpOMmfS7Q4",
    });
  });

  it("reads a Drive file named <id> — <title>", () => {
    const c = classifyKey(
      "drive/WRESTLING_ARCHIVE/downloads/0-kdeYYhty0 — Dick the Bruiser vs Crusher 1975.mp4",
    );
    expect(c).toMatchObject({
      sourceKind: "drive",
      youtubeId: "0-kdeYYhty0",
      sourceTitle: "Dick the Bruiser vs Crusher 1975",
      filedUnder: "WRESTLING_ARCHIVE/downloads",
    });
  });

  it("keeps a Drive file with no id in its name", () => {
    const c = classifyKey("drive/WRESTLING_ARCHIVE/restored/Show 12.mov");
    expect(c).toMatchObject({
      sourceKind: "drive",
      youtubeId: null,
      filedUnder: "WRESTLING_ARCHIVE/restored",
    });
  });

  it("reads a magazine issue", () => {
    expect(
      classifyKey("publications/inside-wrestling/1969-05/Inside Wrestling - 1969 - May.pdf"),
    ).toMatchObject({ sourceKind: "publication", sourceId: "inside-wrestling/1969-05" });
  });

  it("dates uploads, web captures and scrapes from their prefix", () => {
    expect(classifyKey("upload/2026-12-01/card.jpg")).toMatchObject({
      sourceKind: "upload",
      capturedAt: "2026-12-01",
    });
    expect(classifyKey("web/www.wrestlingdata.com/2026-11-30/page.html")).toMatchObject({
      sourceKind: "web",
      sourceId: "www.wrestlingdata.com",
      capturedAt: "2026-11-30",
    });
    expect(classifyKey("scrape/wwa-indianapolis/2026-11-02/titles.tsv")).toMatchObject({
      sourceKind: "scrape",
      sourceId: "wwa-indianapolis",
      capturedAt: "2026-11-02",
    });
  });

  it("files anything else as other", () => {
    expect(classifyKey("loose.bin").sourceKind).toBe("other");
  });
});

describe("isSidecar", () => {
  it("knows the metadata files", () => {
    expect(isSidecar("youtube/abc/abc.info.json")).toBe(true);
    expect(isSidecar("youtube/abc/info.json")).toBe(true);
    expect(isSidecar("publications/x/1969-05/issue.json")).toBe(true);
    expect(isSidecar("web/h/2026-01-01/meta.json")).toBe(true);
    expect(isSidecar("youtube/abc/abc.mkv")).toBe(false);
  });
});

describe("contentTypeFor and mediaKindFor", () => {
  it("map extensions", () => {
    expect(contentTypeFor("a/b.MKV")).toBe("video/x-matroska");
    expect(contentTypeFor("a/b.pdf")).toBe("application/pdf");
    expect(contentTypeFor("a/b.weird")).toBe("application/octet-stream");
    expect(mediaKindFor("a/b.mp4")).toBe("video");
    expect(mediaKindFor("a/b.pdf")).toBe("pdf");
    expect(mediaKindFor("a/b.json")).toBe(null);
  });
});
