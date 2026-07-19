import { describe, expect, it } from "vitest";
import { indentCodeLines } from "../codeBlockIndent";

describe("indentCodeLines", () => {
  describe("indent, collapsed cursor (single line touched)", () => {
    it("indents the line the cursor is on", () => {
      const result = indentCodeLines("hello", 2, 2, "indent");
      expect(result.text).toBe("    hello");
      expect(result.selectionStart).toBe(6);
      expect(result.selectionEnd).toBe(6);
    });

    it("indents only the current line among several, cursor mid-line", () => {
      const text = "line one\nline two\nline three";
      // cursor inside "line two" (offset 12, inside the second line)
      const result = indentCodeLines(text, 12, 12, "indent");
      expect(result.text).toBe("line one\n    line two\nline three");
      // cursor shifted by 4 since it's after the inserted indent on its own line
      expect(result.selectionStart).toBe(16);
      expect(result.selectionEnd).toBe(16);
    });
  });

  describe("indent, multi-line selection", () => {
    it("indents every line touched by the selection", () => {
      const text = "aaa\nbbb\nccc";
      // select from start of "aaa" to somewhere inside "bbb"
      const result = indentCodeLines(text, 0, 5, "indent");
      expect(result.text).toBe("    aaa\n    bbb\nccc");
    });

    it("does not indent a line the selection only touches at its very start boundary", () => {
      const text = "aaa\nbbb\nccc";
      // selection from 0 to 4 = exactly "aaa\n" (up to but not including "bbb")
      const result = indentCodeLines(text, 0, 4, "indent");
      expect(result.text).toBe("    aaa\nbbb\nccc");
    });

    it("indents all three lines when the selection spans the whole text", () => {
      const text = "aaa\nbbb\nccc";
      const result = indentCodeLines(text, 0, text.length, "indent");
      expect(result.text).toBe("    aaa\n    bbb\n    ccc");
    });
  });

  describe("outdent", () => {
    it("removes up to 4 leading spaces from the touched line", () => {
      const result = indentCodeLines("        deep", 4, 4, "outdent");
      expect(result.text).toBe("    deep");
    });

    it("removes fewer spaces when the line has less than 4 leading spaces", () => {
      const result = indentCodeLines("  two", 0, 0, "outdent");
      expect(result.text).toBe("two");
    });

    it("never removes non-whitespace characters when there is no leading whitespace", () => {
      const result = indentCodeLines("noindent", 0, 0, "outdent");
      expect(result.text).toBe("noindent");
      expect(result.selectionStart).toBe(0);
    });

    it("outdents every line touched by a multi-line selection independently", () => {
      const text = "    aaa\n  bbb\nccc";
      const result = indentCodeLines(text, 0, text.length, "outdent");
      expect(result.text).toBe("aaa\nbbb\nccc");
    });

    it("clamps a cursor that was inside the removed leading whitespace to the new line start", () => {
      // cursor at offset 2, inside "    x" (within the leading 4 spaces)
      const result = indentCodeLines("    x", 2, 2, "outdent");
      expect(result.text).toBe("x");
      expect(result.selectionStart).toBe(0);
    });
  });

  describe("round trip", () => {
    it("indent then outdent returns the original text and selection", () => {
      const original = "line one\nline two\nline three";
      const indented = indentCodeLines(original, 0, original.length, "indent");
      const restored = indentCodeLines(
        indented.text,
        indented.selectionStart,
        indented.selectionEnd,
        "outdent",
      );
      expect(restored.text).toBe(original);
      expect(restored.selectionStart).toBe(0);
      expect(restored.selectionEnd).toBe(original.length);
    });
  });

  describe("single-line text (no newlines)", () => {
    it("treats the whole string as one line for both directions", () => {
      expect(indentCodeLines("abc", 1, 1, "indent").text).toBe("    abc");
      expect(indentCodeLines("    abc", 1, 1, "outdent").text).toBe("abc");
    });
  });
});
