import { useEffect, useMemo, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface PdfSearchMatch {
  pageNumber: number;
  snippet: string;
}

const SNIPPET_CONTEXT_CHARS = 40;

function buildSnippet(text: string, matchStart: number, queryLength: number): string {
  const start = Math.max(0, matchStart - SNIPPET_CONTEXT_CHARS);
  const end = Math.min(text.length, matchStart + queryLength + SNIPPET_CONTEXT_CHARS);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

/**
 * Local, in-memory text search over a PDF.js document. Text is extracted
 * lazily — only once `enabled` (the search panel is open), never eagerly
 * on document load — and cached in a plain array for the remainder of the
 * viewer session; nothing is ever sent anywhere or logged (see
 * docs/PDF_ARCHITECTURE.md "PDF Search"). Visual on-canvas highlighting is
 * deliberately not implemented in this phase (documented deferral —
 * reliable page/snippet-level navigation is provided instead); see that
 * same doc section for the rationale.
 */
export function usePdfTextSearch(
  doc: PDFDocumentProxy | null,
  enabled: boolean,
): {
  extracting: boolean;
  hasSearchableText: boolean | null;
  query: string;
  setQuery: (query: string) => void;
  matches: PdfSearchMatch[];
  matchIndex: number;
  goToNext: () => void;
  goToPrevious: () => void;
} {
  const [pagesText, setPagesText] = useState<string[] | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);

  useEffect(() => {
    if (!doc || !enabled || pagesText) return;
    let cancelled = false;
    setExtracting(true);

    void (async () => {
      const texts: string[] = [];
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        if (cancelled) return;
        try {
          const page = await doc.getPage(pageNumber);
          const content = await page.getTextContent();
          const text = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ");
          texts.push(text);
        } catch {
          texts.push("");
        }
      }
      if (cancelled) return;
      setPagesText(texts);
      setExtracting(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [doc, enabled, pagesText]);

  const matches = useMemo<PdfSearchMatch[]>(() => {
    const trimmed = query.trim();
    if (!pagesText || trimmed.length === 0) return [];
    const needle = trimmed.toLowerCase();
    const found: PdfSearchMatch[] = [];
    pagesText.forEach((text, idx) => {
      const haystack = text.toLowerCase();
      let cursor = 0;
      for (;;) {
        const at = haystack.indexOf(needle, cursor);
        if (at === -1) break;
        found.push({ pageNumber: idx + 1, snippet: buildSnippet(text, at, needle.length) });
        cursor = at + needle.length;
      }
    });
    return found;
  }, [pagesText, query]);

  useEffect(() => {
    setMatchIndex(0);
  }, [query]);

  const goToNext = () => {
    if (matches.length === 0) return;
    setMatchIndex((i) => (i + 1) % matches.length);
  };
  const goToPrevious = () => {
    if (matches.length === 0) return;
    setMatchIndex((i) => (i - 1 + matches.length) % matches.length);
  };

  const hasSearchableText = pagesText ? pagesText.some((t) => t.trim().length > 0) : null;

  return { extracting, hasSearchableText, query, setQuery, matches, matchIndex, goToNext, goToPrevious };
}
