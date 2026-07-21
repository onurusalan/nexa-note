/**
 * Phase 14 - safe query normalization and FTS5 MATCH expression
 * construction. User input never reaches SQLite as raw FTS5 syntax:
 * every token is individually quoted (FTS5's own literal-string
 * syntax), which disables every special operator (*, OR, NEAR,
 * parentheses, column filters, hyphen) within that token - a user
 * typing OR or NEAR searches for the literal word, never triggers an
 * operator. This is deliberately *not* a full FTS5 query-syntax
 * passthrough - see docs/SEARCH_FTS5_FOUNDATION.md "Query
 * normalization" for why plain-text-only semantics were chosen over
 * exposing FTS5's operators to user input.
 */

import { MAX_SEARCH_QUERY_LENGTH } from "./searchTypes";

// eslint-disable-next-line no-control-regex -- deliberately matches control characters to strip them from user input, not an accidental/obfuscated pattern
const CONTROL_CHAR_PATTERN = new RegExp("[\\u0000-\\u001F\\u007F]", "g");

/** Trims, collapses internal whitespace, strips control characters (including newlines/tabs), and bounds length - always run before tokenization. */
export function normalizeSearchQuery(raw: string): string {
  const withoutControlChars = raw.replace(CONTROL_CHAR_PATTERN, " ");
  const collapsed = withoutControlChars.replace(/\s+/g, " ").trim();
  return collapsed.slice(0, MAX_SEARCH_QUERY_LENGTH);
}

/** Splits a normalized query into individual literal search tokens - plain whitespace tokenization, no FTS operator parsing of any kind. */
function tokenize(normalizedQuery: string): string[] {
  return normalizedQuery.split(" ").filter((token) => token.length > 0);
}

/**
 * Builds a safe FTS5 MATCH argument from user input, or null when the
 * query has no real searchable tokens (empty/whitespace-only) - a null
 * return means the caller should skip the MATCH query entirely rather
 * than run an expensive/meaningless full-table operation. Every token
 * is wrapped in double quotes with any embedded quote doubled (FTS5's
 * own escaping rule for a literal string), so double-quote, asterisk,
 * OR, NEAR, parentheses, hyphen, and column-filter syntax
 * (column:term) are all treated as literal text, never as FTS5 syntax.
 * Multiple tokens are implicitly AND-ed (FTS5's default between
 * adjacent string tokens).
 */
export function buildFts5MatchExpression(normalizedQuery: string): string | null {
  const tokens = tokenize(normalizedQuery);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" ");
}
