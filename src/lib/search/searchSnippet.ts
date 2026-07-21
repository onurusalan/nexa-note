/**
 * Phase 14 — safe snippet markers and parsing. FTS5's own `snippet()`
 * SQL function wraps each match in caller-chosen start/end strings;
 * this app chooses two non-printable ASCII control characters
 * (``/``) rather than HTML tags — they can never
 * legitimately appear in real user text, need no HTML escaping, and a
 * future Phase 15 UI can render a highlighted snippet entirely with
 * plain React text nodes (`{beforeText}<mark>{matchText}</mark>{afterText}`)
 * without ever needing `dangerouslySetInnerHTML`. See
 * docs/SEARCH_FTS5_FOUNDATION.md "Snippets".
 */

export const SNIPPET_MATCH_START = "";
export const SNIPPET_MATCH_END = "";

export interface SnippetMatchRange {
  start: number;
  end: number;
}

export interface ParsedSnippet {
  /** Plain text with every marker stripped — safe to render as-is, no HTML of any kind. */
  text: string;
  /** Character ranges (into `text`) that were highlighted matches. */
  matches: readonly SnippetMatchRange[];
}

/**
 * Strips the sentinel markers out of a raw `snippet()` result and
 * records the plain-text character ranges they bracketed. Defensive
 * against malformed/unbalanced markers (an odd count, a stray end
 * marker with no start) — never throws, worst case treats a stray
 * marker as plain text with no highlighted range.
 */
export function parseSnippetMarkers(raw: string): ParsedSnippet {
  let text = "";
  const matches: SnippetMatchRange[] = [];
  let matchStart: number | null = null;

  for (const char of raw) {
    if (char === SNIPPET_MATCH_START) {
      matchStart = text.length;
      continue;
    }
    if (char === SNIPPET_MATCH_END) {
      if (matchStart !== null) {
        matches.push({ start: matchStart, end: text.length });
        matchStart = null;
      }
      continue;
    }
    text += char;
  }
  // An unterminated start marker (shouldn't happen with FTS5's own
  // well-formed output, but never trusted blindly) — the highlighted
  // range simply extends to the end of the available text.
  if (matchStart !== null) {
    matches.push({ start: matchStart, end: text.length });
  }

  return { text, matches };
}

/** True if a raw `snippet()` result actually contains a match (used to pick which column's snippet to prefer — body over metadata over title). */
export function snippetHasMatch(raw: string): boolean {
  return raw.includes(SNIPPET_MATCH_START);
}
