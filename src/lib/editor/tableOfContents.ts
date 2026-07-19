import { extractInlineText } from "../pageContentCodec";
import type { EditorBlock } from "../../domain/pageContent";

export type HeadingLevel = 1 | 2 | 3;

export interface TocEntry {
  /** The heading block's own stable BlockNote id — used to scroll/focus it, never displayed. */
  id: string;
  level: HeadingLevel;
  text: string;
}

const HEADING_LEVELS: ReadonlySet<number> = new Set([1, 2, 3]);

/**
 * Derives a flat, ordered table of contents from H1-H3 headings — never
 * stored, recomputed from the live document on every change. Duplicate
 * heading text is kept as separate entries (each still has its own
 * unique block id to scroll to); empty headings (no text, or a heading
 * with only whitespace) are skipped since they have nothing to show and
 * nowhere meaningful to represent in the list. See
 * docs/TABLE_OF_CONTENTS.md.
 */
export function extractHeadings(blocks: EditorBlock[]): TocEntry[] {
  const entries: TocEntry[] = [];

  const visit = (block: EditorBlock): void => {
    const b = block as unknown as {
      id?: unknown;
      type?: unknown;
      props?: { level?: unknown };
      content?: unknown;
      children?: unknown;
    };
    if (b.type === "heading" && typeof b.id === "string" && HEADING_LEVELS.has(b.props?.level as number)) {
      const text = extractInlineText(b.content).trim();
      if (text.length > 0) {
        entries.push({ id: b.id, level: b.props!.level as HeadingLevel, text });
      }
    }
    if (Array.isArray(b.children)) {
      for (const child of b.children as EditorBlock[]) visit(child);
    }
  };

  for (const block of blocks) visit(block);
  return entries;
}
