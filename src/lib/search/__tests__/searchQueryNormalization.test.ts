import { describe, expect, test } from "vitest";
import { buildFts5MatchExpression, normalizeSearchQuery } from "../searchQueryNormalization";
import { MAX_SEARCH_QUERY_LENGTH } from "../searchTypes";

describe("normalizeSearchQuery", () => {
  test("trims outer whitespace", () => {
    expect(normalizeSearchQuery("  hello  ")).toBe("hello");
  });
  test("collapses repeated internal whitespace", () => {
    expect(normalizeSearchQuery("hello    world")).toBe("hello world");
  });
  test("strips newlines and tabs, collapsing them to a single space", () => {
    expect(normalizeSearchQuery("hello\n\tworld")).toBe("hello world");
  });
  test("strips other ASCII control characters", () => {
    expect(normalizeSearchQuery("hello\x00\x01\x1Fworld")).toBe("hello world");
  });
  test("bounds length to MAX_SEARCH_QUERY_LENGTH", () => {
    const long = "a".repeat(MAX_SEARCH_QUERY_LENGTH + 50);
    expect(normalizeSearchQuery(long)).toHaveLength(MAX_SEARCH_QUERY_LENGTH);
  });
  test("preserves meaningful Unicode (Turkish, Polish, emoji)", () => {
    expect(normalizeSearchQuery("Türkçe müşteri")).toBe("Türkçe müşteri");
    expect(normalizeSearchQuery("Wrocław Łódź")).toBe("Wrocław Łódź");
    expect(normalizeSearchQuery("hello 🎉 world")).toBe("hello 🎉 world");
  });
  test("empty string stays empty", () => {
    expect(normalizeSearchQuery("")).toBe("");
  });
  test("whitespace-only collapses to empty", () => {
    expect(normalizeSearchQuery("   \n\t  ")).toBe("");
  });
});

describe("buildFts5MatchExpression", () => {
  test("returns null for an empty query", () => {
    expect(buildFts5MatchExpression("")).toBeNull();
  });
  test("wraps a single token in quotes", () => {
    expect(buildFts5MatchExpression("hello")).toBe('"hello"');
  });
  test("wraps multiple tokens, implicitly AND-ed", () => {
    expect(buildFts5MatchExpression("hello world")).toBe('"hello" "world"');
  });
  test("neutralizes OR as a literal token, not an operator", () => {
    expect(buildFts5MatchExpression("cats OR dogs")).toBe('"cats" "OR" "dogs"');
  });
  test("neutralizes NEAR as a literal token", () => {
    expect(buildFts5MatchExpression("a NEAR b")).toBe('"a" "NEAR" "b"');
  });
  test("neutralizes asterisk (prefix wildcard) as literal text", () => {
    expect(buildFts5MatchExpression("hello*")).toBe('"hello*"');
  });
  test("neutralizes parentheses as literal text", () => {
    expect(buildFts5MatchExpression("(hello)")).toBe('"(hello)"');
  });
  test("escapes an embedded double quote by doubling it", () => {
    expect(buildFts5MatchExpression('say "hi"')).toBe('"say" """hi"""');
  });
  test("neutralizes a column-filter-looking token as literal text", () => {
    expect(buildFts5MatchExpression("title:secret")).toBe('"title:secret"');
  });
  test("neutralizes a hyphen (FTS5 NOT operator) as literal text", () => {
    expect(buildFts5MatchExpression("a -b")).toBe('"a" "-b"');
  });
  test("handles Turkish text", () => {
    expect(buildFts5MatchExpression("müşteri yanıtı")).toBe('"müşteri" "yanıtı"');
  });
  test("handles Polish text", () => {
    expect(buildFts5MatchExpression("Wrocław Łódź")).toBe('"Wrocław" "Łódź"');
  });
  test("a SQL-injection-looking string is treated as plain literal text", () => {
    const result = buildFts5MatchExpression(normalizeSearchQueryForTest("'; DROP TABLE search_documents; --"));
    expect(result).not.toBeNull();
    expect(result).not.toContain("DROP TABLE search_documents;"); // never appears unquoted/unescaped as a bare fragment
  });
});

// Local helper so the SQL-injection test above exercises the real
// normalize -> build pipeline exactly like a caller would.
function normalizeSearchQueryForTest(raw: string): string {
  return normalizeSearchQuery(raw);
}
