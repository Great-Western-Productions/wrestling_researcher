import { describe, expect, it } from "vitest";
import { fromInfoJson, fromIssueJson, sidecarCandidates } from "@/lake/meta";

describe("fromInfoJson", () => {
  it("takes title, channel, date and URL from yt-dlp", () => {
    expect(
      fromInfoJson({
        id: "0-kdeYYhty0",
        title: "WWA Wrestling 1975",
        channel: "Indy Wrestling Vault",
        uploader: "someone else",
        upload_date: "20140312",
        webpage_url: "https://www.youtube.com/watch?v=0-kdeYYhty0",
      }),
    ).toEqual({
      youtubeId: "0-kdeYYhty0",
      sourceTitle: "WWA Wrestling 1975",
      sourceChannel: "Indy Wrestling Vault",
      sourcePublishedAt: "2014-03-12",
      sourceUrl: "https://www.youtube.com/watch?v=0-kdeYYhty0",
    });
  });

  it("falls back to the uploader and tolerates missing fields", () => {
    expect(fromInfoJson({ uploader: "u" })).toEqual({
      youtubeId: null,
      sourceTitle: null,
      sourceChannel: "u",
      sourcePublishedAt: null,
      sourceUrl: null,
    });
  });
});

describe("fromIssueJson", () => {
  it("takes the title and pages", () => {
    expect(
      fromIssueJson({
        publication: "inside-wrestling",
        issue: "1969-05",
        title: "Inside Wrestling 1969-05",
        pages: null,
      }),
    ).toEqual({
      sourceTitle: "Inside Wrestling 1969-05",
      sourceId: "inside-wrestling/1969-05",
      pages: null,
    });
  });
});

describe("sidecarCandidates", () => {
  it("lists info.json names for a video", () => {
    expect(sidecarCandidates("youtube/abc/abc.mkv")).toEqual([
      "youtube/abc/abc.info.json",
      "youtube/abc/info.json",
    ]);
  });
  it("lists issue.json for a PDF", () => {
    expect(sidecarCandidates("publications/x/1969-05/X - 1969 - May.pdf")).toEqual([
      "publications/x/1969-05/issue.json",
    ]);
  });
});
