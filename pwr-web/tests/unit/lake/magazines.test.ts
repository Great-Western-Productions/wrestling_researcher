import { describe, expect, it } from "vitest";
import {
  issueLabel,
  layerStamp,
  pageKey,
  periodicalName,
  periodicalOf,
} from "@/lib/lake/magazines";

describe("periodicalOf", () => {
  it("is the folder under publications/", () => {
    expect(
      periodicalOf("publications/inside-wrestling/1969-05/Inside Wrestling - 1969 - May.pdf"),
    ).toBe("inside-wrestling");
  });

  it("is 'other' for a PDF outside publications/", () => {
    expect(periodicalOf("drive/My Drive/BACKGROUND_RESEARCH/Magazines/GLOW 1988 March.pdf")).toBe(
      "other",
    );
  });
});

describe("periodicalName", () => {
  it("title-cases the folder name", () => {
    expect(periodicalName("inside-wrestling")).toBe("Inside Wrestling");
    expect(periodicalName("the_wrestler")).toBe("The Wrestler");
    expect(periodicalName("other")).toBe("Other");
  });
});

describe("issueLabel", () => {
  it("names the month of a YYYY-MM issue", () => {
    expect(issueLabel("1969-05")).toBe("May 1969");
    expect(issueLabel("1972-12-01")).toBe("December 1972");
  });

  it("keeps a year, and anything else as it is", () => {
    expect(issueLabel("1985")).toBe("1985");
    expect(issueLabel("Annual 1974")).toBe("Annual 1974");
    expect(issueLabel(null)).toBeNull();
  });
});

describe("pageKey", () => {
  it("pads the page number to four digits under the layer prefix", () => {
    expect(pageKey("text/54/ocr-20261209T030405", 10, "jpg")).toBe(
      "text/54/ocr-20261209T030405/0010.jpg",
    );
    expect(pageKey("text/54/ocr-20261209T030405", 1, "json")).toBe(
      "text/54/ocr-20261209T030405/0001.json",
    );
  });
});

describe("layerStamp", () => {
  it("is the last part of the layer prefix", () => {
    expect(layerStamp("text/54/ocr-20261209T030405")).toBe("ocr-20261209T030405");
  });
});
