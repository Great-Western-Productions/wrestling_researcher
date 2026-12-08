import { describe, expect, it } from "vitest";
import { isGoneError } from "@/lake/youtube";

describe("isGoneError", () => {
  it.each([
    "ERROR: [youtube] AAAAAAAAAAA: Video unavailable",
    "ERROR: [youtube] AAAAAAAAAAA: Private video. Sign in if you've been granted access",
    "ERROR: [youtube] AAAAAAAAAAA: This video has been removed by the uploader",
    "ERROR: [youtube] AAAAAAAAAAA: Video unavailable. This video is no longer available because the YouTube account associated with this video has been terminated.",
    "ERROR: [youtube] AAAAAAAAAAA: This video has been removed for violating YouTube's Terms of Service",
  ])("treats %s as a removed source", (stderr) => {
    expect(isGoneError(stderr)).toBe(true);
  });

  it.each([
    "ERROR: [youtube] AAAAAAAAAAA: Unable to download API page: <urlopen error [Errno 8] nodename nor servname provided, or not known>",
    "ERROR: [youtube] AAAAAAAAAAA: Unable to download webpage: The read operation timed out",
    "ERROR: [youtube] AAAAAAAAAAA: HTTP Error 429: Too Many Requests",
    "Command failed: yt-dlp (killed by SIGTERM)",
    "spawn yt-dlp ENOENT",
  ])("treats %s as a failure worth retrying", (stderr) => {
    expect(isGoneError(stderr)).toBe(false);
  });
});
