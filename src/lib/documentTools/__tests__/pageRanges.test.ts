import { describe, expect, it } from "vitest";
import { parsePageRanges } from "../pageRanges";

describe("parsePageRanges", () => {
  it("parses a mix of single pages and ranges in order", () => {
    const result = parsePageRanges("1-3,5,8-10", 20);
    expect(result).toEqual({ status: "success", pages: [1, 2, 3, 5, 8, 9, 10] });
  });

  it("parses a single page", () => {
    expect(parsePageRanges("4", 10)).toEqual({ status: "success", pages: [4] });
  });

  it("parses a single range", () => {
    expect(parsePageRanges("2-4", 10)).toEqual({ status: "success", pages: [2, 3, 4] });
  });

  it("dedupes overlapping ranges, keeping first-seen order", () => {
    const result = parsePageRanges("1-3,2-5", 10);
    expect(result).toEqual({ status: "success", pages: [1, 2, 3, 4, 5] });
  });

  it("dedupes an explicit duplicate page", () => {
    expect(parsePageRanges("1,1,2", 10)).toEqual({ status: "success", pages: [1, 2] });
  });

  it("tolerates whitespace around segments", () => {
    expect(parsePageRanges(" 1 , 2-3 ", 10)).toEqual({ status: "success", pages: [1, 2, 3] });
  });

  it("rejects an empty expression", () => {
    const result = parsePageRanges("", 10);
    expect(result.status).toBe("error");
  });

  it("rejects an all-whitespace expression", () => {
    const result = parsePageRanges("   ", 10);
    expect(result.status).toBe("error");
  });

  it("rejects page zero", () => {
    const result = parsePageRanges("0", 10);
    expect(result.status).toBe("error");
  });

  it("rejects a negative page", () => {
    const result = parsePageRanges("-1", 10);
    expect(result.status).toBe("error");
  });

  it("rejects a reversed range", () => {
    const result = parsePageRanges("5-3", 10);
    expect(result.status).toBe("error");
    if (result.status === "error") expect(result.message).toMatch(/reversed/i);
  });

  it("rejects an out-of-range page", () => {
    const result = parsePageRanges("15", 10);
    expect(result.status).toBe("error");
    if (result.status === "error") expect(result.message).toMatch(/only has 10 pages/i);
  });

  it("rejects an out-of-range end of a range", () => {
    const result = parsePageRanges("8-15", 10);
    expect(result.status).toBe("error");
  });

  it("rejects invalid punctuation", () => {
    const result = parsePageRanges("1..3", 10);
    expect(result.status).toBe("error");
  });

  it("rejects a trailing comma (empty segment)", () => {
    const result = parsePageRanges("1,2,", 10);
    expect(result.status).toBe("error");
  });

  it("rejects a leading comma (empty segment)", () => {
    const result = parsePageRanges(",1,2", 10);
    expect(result.status).toBe("error");
  });

  it("rejects non-numeric text", () => {
    const result = parsePageRanges("abc", 10);
    expect(result.status).toBe("error");
  });

  it("rejects an extremely long expression", () => {
    const huge = Array.from({ length: 3000 }, (_, i) => i + 1).join(",");
    const result = parsePageRanges(huge, 10000);
    expect(result.status).toBe("error");
  });

  it("handles a single-page document (maxPage = 1)", () => {
    expect(parsePageRanges("1", 1)).toEqual({ status: "success", pages: [1] });
    expect(parsePageRanges("2", 1).status).toBe("error");
  });
});
