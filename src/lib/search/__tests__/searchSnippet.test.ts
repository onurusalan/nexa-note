import { describe, expect, test } from "vitest";
import { SNIPPET_MATCH_END, SNIPPET_MATCH_START, parseSnippetMarkers, snippetHasMatch } from "../searchSnippet";

describe("parseSnippetMarkers", () => {
  test("plain text with no markers has no matches", () => {
    const result = parseSnippetMarkers("hello world");
    expect(result.text).toBe("hello world");
    expect(result.matches).toEqual([]);
  });

  test("strips markers and records the highlighted range", () => {
    const raw = `hello ${SNIPPET_MATCH_START}world${SNIPPET_MATCH_END}!`;
    const result = parseSnippetMarkers(raw);
    expect(result.text).toBe("hello world!");
    expect(result.matches).toEqual([{ start: 6, end: 11 }]);
    expect(result.text.slice(result.matches[0].start, result.matches[0].end)).toBe("world");
  });

  test("handles multiple separate matches", () => {
    const raw = `${SNIPPET_MATCH_START}cats${SNIPPET_MATCH_END} and ${SNIPPET_MATCH_START}dogs${SNIPPET_MATCH_END}`;
    const result = parseSnippetMarkers(raw);
    expect(result.text).toBe("cats and dogs");
    expect(result.matches).toHaveLength(2);
    expect(result.text.slice(result.matches[0].start, result.matches[0].end)).toBe("cats");
    expect(result.text.slice(result.matches[1].start, result.matches[1].end)).toBe("dogs");
  });

  test("never throws on malformed/unbalanced markers (stray end marker)", () => {
    expect(() => parseSnippetMarkers(`hello ${SNIPPET_MATCH_END}world`)).not.toThrow();
  });

  test("never throws on an unterminated start marker", () => {
    const result = parseSnippetMarkers(`hello ${SNIPPET_MATCH_START}world`);
    expect(result.text).toBe("hello world");
    expect(result.matches).toEqual([{ start: 6, end: 11 }]);
  });

  test("preserves Turkish text around a match", () => {
    const raw = `${SNIPPET_MATCH_START}müşteri${SNIPPET_MATCH_END} yanıtı çok başarılı`;
    const result = parseSnippetMarkers(raw);
    expect(result.text).toBe("müşteri yanıtı çok başarılı");
  });

  test("script tags in content are preserved as inert plain text, never executable", () => {
    const raw = `<script>alert(1)</script> ${SNIPPET_MATCH_START}test${SNIPPET_MATCH_END}`;
    const result = parseSnippetMarkers(raw);
    expect(result.text).toContain("<script>alert(1)</script>");
    // The important guarantee is structural: this is a plain string,
    // never parsed as HTML by this function or its caller — there is
    // no dangerouslySetInnerHTML anywhere near this data.
    expect(typeof result.text).toBe("string");
  });

  test("img onerror content is preserved as inert plain text", () => {
    const raw = `<img onerror=alert(1)> ${SNIPPET_MATCH_START}safe${SNIPPET_MATCH_END}`;
    const result = parseSnippetMarkers(raw);
    expect(result.text).toContain("<img onerror=alert(1)>");
  });

  test("preserves quotes and ampersands verbatim (no HTML entity encoding needed for plain text)", () => {
    const result = parseSnippetMarkers(`quotes "here" & ampersand`);
    expect(result.text).toBe('quotes "here" & ampersand');
  });
});

describe("snippetHasMatch", () => {
  test("true when a start marker is present", () => {
    expect(snippetHasMatch(`hello ${SNIPPET_MATCH_START}world${SNIPPET_MATCH_END}`)).toBe(true);
  });
  test("false for plain text", () => {
    expect(snippetHasMatch("hello world")).toBe(false);
  });
  test("false for an empty string", () => {
    expect(snippetHasMatch("")).toBe(false);
  });
});
