import { describe, expect, test } from "vitest";
import { isMeaningfullyBlankWhiteboard } from "../blankWhiteboard";

describe("isMeaningfullyBlankWhiteboard", () => {
  test("an empty element array is blank", () => {
    expect(isMeaningfullyBlankWhiteboard([])).toBe(true);
  });

  test("an array containing only deleted elements is blank", () => {
    expect(isMeaningfullyBlankWhiteboard([{ isDeleted: true }, { isDeleted: true }])).toBe(true);
  });

  test("a mix of deleted and one live element is not blank", () => {
    expect(isMeaningfullyBlankWhiteboard([{ isDeleted: true }, { isDeleted: false }])).toBe(false);
  });

  test("one live text element is not blank", () => {
    expect(isMeaningfullyBlankWhiteboard([{ isDeleted: false }])).toBe(false);
  });

  test("an element with isDeleted undefined (treated as live) is not blank", () => {
    expect(isMeaningfullyBlankWhiteboard([{}])).toBe(false);
  });

  test("one live shape among several deleted ones is not blank", () => {
    expect(
      isMeaningfullyBlankWhiteboard([
        { isDeleted: true },
        { isDeleted: true },
        { isDeleted: false },
        { isDeleted: true },
      ]),
    ).toBe(false);
  });

  // The predicate is type-agnostic by design (see module doc comment)
  // — every element shape below is "live" purely via `isDeleted`,
  // regardless of what kind of content it represents.
  test.each([
    ["arrow"],
    ["line"],
    ["freedraw"],
    ["image"],
    ["frame"],
    ["a page-link-carrying shape (link set, isDeleted false)"],
    ["a component-library-inserted element"],
    ["a template element"],
    ["a connector label (bound text)"],
    ["a decision-branch node"],
    ["a decision-branch arrow"],
    ["a sticky note"],
  ])("a live %s makes the board not blank", (_label) => {
    expect(isMeaningfullyBlankWhiteboard([{ isDeleted: false }])).toBe(false);
  });
});
