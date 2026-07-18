import type { EditorBlock } from "../domain/pageContent";
import { extractPlainText } from "./pageContentCodec";

export interface VersionDiffSummary {
  titleChanged: boolean;
  wordCountDelta: number;
  blockCountDelta: number;
  attachmentCountDelta: number;
}

const ATTACHMENT_BLOCK_TYPES = new Set(["image", "pdf", "genericFile"]);

function countBlocksRecursive(blocks: EditorBlock[]): number {
  let count = 0;
  const visit = (list: EditorBlock[]) => {
    for (const block of list) {
      count += 1;
      const children = (block as unknown as { children?: unknown }).children;
      if (Array.isArray(children)) visit(children as EditorBlock[]);
    }
  };
  visit(blocks);
  return count;
}

function countAttachmentBlocksRecursive(blocks: EditorBlock[]): number {
  let count = 0;
  const visit = (list: EditorBlock[]) => {
    for (const block of list) {
      const type = (block as unknown as { type?: unknown }).type;
      if (typeof type === "string" && ATTACHMENT_BLOCK_TYPES.has(type)) count += 1;
      const children = (block as unknown as { children?: unknown }).children;
      if (Array.isArray(children)) visit(children as EditorBlock[]);
    }
  };
  visit(blocks);
  return count;
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
}

/**
 * A practical, reliable comparison — never a character-level diff (too
 * easy to get subtly wrong for BlockNote's rich block/inline structure;
 * see docs/VERSION_HISTORY_ARCHITECTURE.md "Version Comparison" for why
 * this was deliberately kept simple). All counts are computed from
 * already-parsed/validated blocks, never by re-parsing raw JSON here.
 */
export function computeVersionDiffSummary(
  currentTitle: string,
  currentBlocks: EditorBlock[],
  otherTitle: string,
  otherBlocks: EditorBlock[],
): VersionDiffSummary {
  return {
    titleChanged: currentTitle !== otherTitle,
    wordCountDelta: wordCount(extractPlainText(currentBlocks)) - wordCount(extractPlainText(otherBlocks)),
    blockCountDelta: countBlocksRecursive(currentBlocks) - countBlocksRecursive(otherBlocks),
    attachmentCountDelta:
      countAttachmentBlocksRecursive(currentBlocks) - countAttachmentBlocksRecursive(otherBlocks),
  };
}
