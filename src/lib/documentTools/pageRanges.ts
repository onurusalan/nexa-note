/**
 * Parses a page-range expression like `1-3,5,8-10` into an ordered,
 * deduplicated list of 1-indexed page numbers — used by the PDF Split
 * tool's "custom ranges" mode. See docs/PDF_TOOLS.md "Range Syntax".
 *
 * Deliberately pure and dependency-free (no `lopdf`/PDF.js import) so it
 * stays trivially unit-testable and reusable from any future tool
 * needing the same syntax (e.g. a future "PDF to Images" page range).
 */

const MAX_EXPRESSION_LENGTH = 2000;

export type PageRangeParseResult =
  | { status: "success"; pages: number[] }
  | { status: "error"; message: string };

export function parsePageRanges(input: string, maxPage: number): PageRangeParseResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { status: "error", message: "Enter at least one page or range." };
  }
  if (trimmed.length > MAX_EXPRESSION_LENGTH) {
    return { status: "error", message: "That range is too long." };
  }

  const segments = trimmed.split(",").map((s) => s.trim());
  const pages: number[] = [];
  const seen = new Set<number>();

  for (const segment of segments) {
    if (segment.length === 0) {
      return { status: "error", message: "Remove any empty entries (e.g. a trailing comma)." };
    }

    const rangeMatch = /^(\d+)-(\d+)$/.exec(segment);
    const singleMatch = /^(\d+)$/.exec(segment);

    if (singleMatch) {
      const page = Number(singleMatch[1]);
      const error = validatePage(page, maxPage);
      if (error) return { status: "error", message: error };
      if (!seen.has(page)) {
        seen.add(page);
        pages.push(page);
      }
      continue;
    }

    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      const startError = validatePage(start, maxPage);
      if (startError) return { status: "error", message: startError };
      const endError = validatePage(end, maxPage);
      if (endError) return { status: "error", message: endError };
      if (start > end) {
        return {
          status: "error",
          message: `"${segment}" is reversed — the start page must come before the end page.`,
        };
      }
      for (let page = start; page <= end; page++) {
        if (!seen.has(page)) {
          seen.add(page);
          pages.push(page);
        }
      }
      continue;
    }

    return { status: "error", message: `"${segment}" isn't a valid page or range.` };
  }

  if (pages.length === 0) {
    return { status: "error", message: "Enter at least one page or range." };
  }

  return { status: "success", pages };
}

function validatePage(page: number, maxPage: number): string | null {
  if (page === 0) return "Page numbers start at 1.";
  if (page < 0) return "Page numbers can't be negative.";
  if (page > maxPage) return `This PDF only has ${maxPage} page${maxPage === 1 ? "" : "s"}.`;
  return null;
}
