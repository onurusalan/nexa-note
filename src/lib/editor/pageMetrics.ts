import { extractPlainText } from "../pageContentCodec";
import type { EditorBlock } from "../../domain/pageContent";

export interface PageMetrics {
  wordCount: number;
  /** Length of the page's plain-text form (see `extractPlainText`), leading/trailing whitespace trimmed but internal spaces and block-separating newlines counted — the same convention most word processors use. */
  characterCount: number;
  /** `Math.round(wordCount / 200)`, floored at 1 whenever `wordCount > 0` (0 when the page is empty) — a widely used but explicitly non-scientific average reading speed, not a personalized or measured estimate. */
  readingTimeMinutes: number;
  /** Image, PDF, and generic-file blocks. */
  attachmentCount: number;
  audioCount: number;
  whiteboardCount: number;
}

const READING_WORDS_PER_MINUTE = 200;

/**
 * Locale-aware word segmentation via `Intl.Segmenter` — correct for
 * both Turkish and English text (and safe for anything else; word
 * segmentation isn't Turkish-specific the way case folding is, but
 * the directive calls out testing it explicitly against Turkish
 * text). Falls back to a plain whitespace split in any environment
 * where `Intl.Segmenter` doesn't exist or throws — see
 * `countWordsFallback` below, exported and independently tested so
 * the fallback path itself has real coverage, not just the
 * assumption that the primary path always succeeds.
 */
export function countWords(text: string): number {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    try {
      const segmenter = new Intl.Segmenter("tr", { granularity: "word" });
      let count = 0;
      for (const { isWordLike } of segmenter.segment(text)) {
        if (isWordLike) count += 1;
      }
      return count;
    } catch {
      return countWordsFallback(text);
    }
  }
  return countWordsFallback(text);
}

/** Whitespace-split fallback for `countWords` — deliberately simple and locale-agnostic; used only when `Intl.Segmenter` is unavailable. */
export function countWordsFallback(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/u).filter((word) => word.length > 0).length;
}

function estimateReadingTimeMinutes(wordCount: number): number {
  if (wordCount === 0) return 0;
  return Math.max(1, Math.round(wordCount / READING_WORDS_PER_MINUTE));
}

const ATTACHMENT_BLOCK_TYPES: ReadonlySet<string> = new Set(["image", "pdf", "genericFile"]);

/**
 * Derives word/character/reading-time/block-type counts from the live
 * document — never stored, never affecting autosave/versions/
 * `updated_at`. Counts only real editable and caption text (via
 * `extractPlainText`, which already excludes attachment UUIDs,
 * internal URIs, file paths, and runtime button labels by
 * construction — see `docs/EDITOR_ARCHITECTURE.md` "Plain-Text
 * Extraction"). See docs/PAGE_METRICS.md.
 */
export function computePageMetrics(blocks: EditorBlock[]): PageMetrics {
  const text = extractPlainText(blocks).trim();
  const wordCount = countWords(text);

  let attachmentCount = 0;
  let audioCount = 0;
  let whiteboardCount = 0;

  const visit = (block: EditorBlock): void => {
    const b = block as unknown as { type?: unknown; children?: unknown };
    if (typeof b.type === "string") {
      if (ATTACHMENT_BLOCK_TYPES.has(b.type)) attachmentCount += 1;
      else if (b.type === "audioNote") audioCount += 1;
      else if (b.type === "whiteboardNote") whiteboardCount += 1;
    }
    if (Array.isArray(b.children)) {
      for (const child of b.children as EditorBlock[]) visit(child);
    }
  };
  for (const block of blocks) visit(block);

  return {
    wordCount,
    characterCount: text.length,
    readingTimeMinutes: estimateReadingTimeMinutes(wordCount),
    attachmentCount,
    audioCount,
    whiteboardCount,
  };
}
