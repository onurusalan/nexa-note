import { describe, expect, it } from "vitest";
import { clampMatchIndex, findMatches } from "../findReplace";

describe("findMatches", () => {
  it("returns no matches for an empty query", () => {
    expect(findMatches("hello world", "", { caseSensitive: false, wholeWord: false })).toEqual([]);
  });

  it("finds a single case-sensitive match", () => {
    const matches = findMatches("Hello World", "World", { caseSensitive: true, wholeWord: false });
    expect(matches).toEqual([{ start: 6, end: 11 }]);
  });

  it("case-sensitive search does not match a different-case occurrence", () => {
    const matches = findMatches("Hello World", "world", { caseSensitive: true, wholeWord: false });
    expect(matches).toEqual([]);
  });

  it("finds every non-overlapping occurrence in document order", () => {
    const matches = findMatches("cat cat cat", "cat", { caseSensitive: true, wholeWord: false });
    expect(matches).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
      { start: 8, end: 11 },
    ]);
  });

  it("does not double-count overlapping occurrences", () => {
    const matches = findMatches("aaaa", "aa", { caseSensitive: true, wholeWord: false });
    expect(matches).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  describe("whole word", () => {
    it("matches a standalone word but not part of a longer word", () => {
      const matches = findMatches("cat catalog cat", "cat", { caseSensitive: true, wholeWord: true });
      expect(matches).toEqual([
        { start: 0, end: 3 },
        { start: 12, end: 15 },
      ]);
    });

    it("respects word boundaries at Unicode (Turkish) letters, not just ASCII \\b", () => {
      // "ışık" contains "ış" — whole-word "ış" must not match inside it.
      const matches = findMatches("ışık ış", "ış", { caseSensitive: true, wholeWord: true });
      expect(matches).toEqual([{ start: 5, end: 7 }]);
    });
  });

  describe("Turkish case folding", () => {
    it("İstanbul, istanbul, and İSTANBUL are all found case-insensitively", () => {
      const text = "İstanbul is a city. istanbul is also its name. İSTANBUL in caps.";
      const matches = findMatches(text, "istanbul", { caseSensitive: false, wholeWord: false });
      expect(matches).toHaveLength(3);
    });

    it("a case-insensitive search for İstanbul finds all three real-world spellings", () => {
      const text = "İstanbul, istanbul, İSTANBUL";
      const matches = findMatches(text, "İstanbul", { caseSensitive: false, wholeWord: false });
      expect(matches).toHaveLength(3);
    });

    it("ışık (dotless ı) matches case-insensitively against IŞIK-style Turkish casing", () => {
      const text = "ışık ve IŞIK aynı kelime";
      // "IŞIK" in real Turkish uppercase is the correct uppercase of "ışık".
      const matches = findMatches(text, "ışık", { caseSensitive: false, wholeWord: false });
      expect(matches).toHaveLength(2);
    });

    it("süreç matches its own uppercase SÜREÇ", () => {
      const text = "bu süreç ve bu SÜREÇ aynı";
      const matches = findMatches(text, "süreç", { caseSensitive: false, wholeWord: false });
      expect(matches).toHaveLength(2);
    });

    it("individual Turkish letters ş, ğ, ı, İ are each found", () => {
      const text = "ş ğ ı İ";
      expect(findMatches(text, "ş", { caseSensitive: true, wholeWord: false })).toHaveLength(1);
      expect(findMatches(text, "ğ", { caseSensitive: true, wholeWord: false })).toHaveLength(1);
      expect(findMatches(text, "ı", { caseSensitive: true, wholeWord: false })).toHaveLength(1);
      expect(findMatches(text, "İ", { caseSensitive: true, wholeWord: false })).toHaveLength(1);
    });

    it("case-sensitive search distinguishes İ (dotted) from I (dotless ASCII)", () => {
      const text = "İstanbul Istanbul";
      const dotted = findMatches(text, "İstanbul", { caseSensitive: true, wholeWord: false });
      const dotless = findMatches(text, "Istanbul", { caseSensitive: true, wholeWord: false });
      expect(dotted).toEqual([{ start: 0, end: 8 }]);
      expect(dotless).toEqual([{ start: 9, end: 17 }]);
    });

    it("mixed Turkish and English text: söz and word are found independently", () => {
      const text = "This söz means word in Turkish, and word means söz in English (jokingly).";
      expect(findMatches(text, "söz", { caseSensitive: false, wholeWord: false })).toHaveLength(2);
      expect(findMatches(text, "word", { caseSensitive: false, wholeWord: false })).toHaveLength(2);
    });
  });
});

describe("clampMatchIndex", () => {
  it("returns 0 for an empty list regardless of index", () => {
    expect(clampMatchIndex(5, 0)).toBe(0);
    expect(clampMatchIndex(0, 0)).toBe(0);
  });

  it("clamps a too-large index to the last valid one", () => {
    expect(clampMatchIndex(10, 3)).toBe(2);
  });

  it("clamps a negative index to 0", () => {
    expect(clampMatchIndex(-1, 3)).toBe(0);
  });

  it("leaves an in-range index unchanged", () => {
    expect(clampMatchIndex(1, 3)).toBe(1);
  });
});
