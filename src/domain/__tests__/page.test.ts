import { describe, expect, it } from "vitest";
import {
  MAX_TITLE_LENGTH,
  pageTitleSchema,
  recentPagesLimitSchema,
  MAX_RECENT_PAGES_LIMIT,
} from "../page";

describe("pageTitleSchema", () => {
  it("accepts a normal title", () => {
    expect(pageTitleSchema.parse("My Page")).toBe("My Page");
  });

  it("trims surrounding whitespace", () => {
    expect(pageTitleSchema.parse("  My Page  ")).toBe("My Page");
  });

  it("rejects an empty title", () => {
    expect(() => pageTitleSchema.parse("")).toThrow();
  });

  it("rejects a whitespace-only title", () => {
    expect(() => pageTitleSchema.parse("   ")).toThrow();
  });

  it("accepts a title at exactly the maximum length", () => {
    const title = "a".repeat(MAX_TITLE_LENGTH);
    expect(pageTitleSchema.parse(title)).toBe(title);
  });

  it("rejects a title longer than the maximum length", () => {
    const title = "a".repeat(MAX_TITLE_LENGTH + 1);
    expect(() => pageTitleSchema.parse(title)).toThrow();
  });
});

describe("recentPagesLimitSchema", () => {
  it("accepts a positive integer within bounds", () => {
    expect(recentPagesLimitSchema.parse(10)).toBe(10);
  });

  it("rejects zero", () => {
    expect(() => recentPagesLimitSchema.parse(0)).toThrow();
  });

  it("rejects a negative number", () => {
    expect(() => recentPagesLimitSchema.parse(-5)).toThrow();
  });

  it("rejects a non-integer", () => {
    expect(() => recentPagesLimitSchema.parse(1.5)).toThrow();
  });

  it("rejects a limit above the maximum", () => {
    expect(() => recentPagesLimitSchema.parse(MAX_RECENT_PAGES_LIMIT + 1)).toThrow();
  });
});
