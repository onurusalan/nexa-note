/**
 * Pure text-matching logic for current-page find and replace —
 * deliberately separated from any ProseMirror/BlockNote API (see
 * `findReplaceExtension.ts` for the editor-facing adapter) so the
 * tricky case-folding/word-boundary logic is unit-testable without a
 * real editor instance. See docs/FIND_AND_REPLACE.md.
 */

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface FindMatch {
  /** Character offset into the searched text, inclusive. */
  start: number;
  /** Character offset into the searched text, exclusive. */
  end: number;
}

/**
 * Turkish-aware case folding: `String.prototype.toLowerCase()` uses
 * English casing rules, which fold `İ` (dotted capital I) to `i̇` (a
 * combining-dot sequence) and `I` (dotless capital I) to `i` — losing
 * the real distinction Turkish makes between `İ`/`i` (dotted pair) and
 * `I`/`ı` (dotless pair). `toLocaleLowerCase("tr")` folds each
 * correctly (`İ`→`i`, `I`→`ı`), which is also why a case-insensitive
 * search for a literal ASCII "I" will *not* match a dotted "i" — a
 * genuine Turkish orthographic distinction, not a bug. Every other
 * ASCII letter folds identically to the default English rules, so this
 * is also correct for plain English/Latin text — no locale switch is
 * needed.
 */
function foldCase(text: string): string {
  return text.toLocaleLowerCase("tr");
}

/** A real Unicode "word" character (letter, number, or underscore) — `\b` in JS regex is ASCII-only and would silently misplace word boundaries around Turkish letters like `ış`/`ğ`/`ç`. */
function isWordChar(char: string | undefined): boolean {
  if (!char) return false;
  return /[\p{L}\p{N}_]/u.test(char);
}

/**
 * Finds every non-overlapping occurrence of `query` in `text`. An
 * empty query returns no matches (never every-position-matches, which
 * would be meaningless for a find UI). Whole-word matching checks the
 * real Unicode character just outside each candidate match, not `\b`.
 */
export function findMatches(text: string, query: string, options: FindOptions): FindMatch[] {
  if (query.length === 0) return [];

  const haystack = options.caseSensitive ? text : foldCase(text);
  const needle = options.caseSensitive ? query : foldCase(query);

  const matches: FindMatch[] = [];
  let searchFrom = 0;
  while (searchFrom <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, searchFrom);
    if (index === -1) break;

    const end = index + needle.length;
    if (options.wholeWord) {
      const before = index > 0 ? text[index - 1] : undefined;
      const after = end < text.length ? text[end] : undefined;
      if (isWordChar(before) || isWordChar(after)) {
        searchFrom = index + 1;
        continue;
      }
    }

    matches.push({ start: index, end });
    searchFrom = end > index ? end : index + 1;
  }
  return matches;
}

/** Clamps `index` into `[0, length - 1]`, or `0` for an empty list — used when the active match index needs to stay valid after the match list changes (e.g. the query narrows). */
export function clampMatchIndex(index: number, length: number): number {
  if (length === 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}
