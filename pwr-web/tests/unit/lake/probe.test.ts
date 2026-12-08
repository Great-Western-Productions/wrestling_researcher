import { describe, expect, it } from "vitest";
import { parseFfprobe, parsePdfinfo } from "@/lake/probe";

describe("parseFfprobe", () => {
  it("reads duration, size and codecs", () => {
    expect(
      parseFfprobe({
        format: { duration: "1834.560000" },
        streams: [
          { codec_type: "audio", codec_name: "aac" },
          { codec_type: "video", codec_name: "h264", width: 640, height: 480 },
          {
            codec_type: "video",
            codec_name: "mjpeg",
            width: 120,
            height: 90,
            disposition: { attached_pic: 1 },
          },
        ],
      }),
    ).toEqual({
      durationS: 1834.56,
      width: 640,
      height: 480,
      videoCodec: "h264",
      audioCodec: "aac",
    });
  });

  it("returns nulls when streams are missing", () => {
    expect(parseFfprobe({})).toEqual({
      durationS: null,
      width: null,
      height: null,
      videoCodec: null,
      audioCodec: null,
    });
  });
});

describe("parsePdfinfo", () => {
  it("reads the page count", () => {
    expect(parsePdfinfo("Title:          x\nPages:          68\nEncrypted:      no\n")).toEqual({
      pages: 68,
    });
    expect(parsePdfinfo("Title: x\n")).toEqual({ pages: null });
  });
});
