import {
  EMPTY_PAGE_CONTENT_JSON,
  PAGE_CONTENT_SCHEMA_VERSION,
  storedBlocksSchema,
  type EditorBlock,
} from "../domain/pageContent";
import { InvalidContentError, UnsupportedSchemaVersionError } from "../domain/errors";

/**
 * Parses and structurally validates a raw `content_json` string into a
 * block array. Two distinct failure modes are surfaced as two distinct
 * error types (see `docs/EDITOR_ARCHITECTURE.md` "Content Error Handling"):
 * `JSON.parse` failure or failed structural validation both become
 * {@link InvalidContentError} (the stored bytes don't represent a usable
 * document); a `schemaVersion` newer than this build understands becomes
 * {@link UnsupportedSchemaVersionError} (the bytes are well-formed, but
 * this app version doesn't know how to interpret them). Both are recoverable
 * read-time errors — the caller must not attempt to "fix" the stored row by
 * writing over it; see `isEmptyStoredDocument`/`toInitialBlocks`.
 */
export function parseStoredContent(
  pageId: string,
  contentJson: string,
  schemaVersion: number,
): EditorBlock[] {
  if (schemaVersion > PAGE_CONTENT_SCHEMA_VERSION) {
    throw new UnsupportedSchemaVersionError(pageId, schemaVersion, PAGE_CONTENT_SCHEMA_VERSION);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contentJson);
  } catch (cause) {
    throw new InvalidContentError(pageId, "stored content is not valid JSON", { cause });
  }

  const result = storedBlocksSchema.safeParse(parsed);
  if (!result.success) {
    throw new InvalidContentError(pageId, "stored content is not a valid block array", {
      cause: result.error,
    });
  }

  return result.data as unknown as EditorBlock[];
}

/** True for both `[]` (Phase 1 placeholder) and any future equivalent "no content yet" representation. */
export function isEmptyStoredDocument(blocks: EditorBlock[]): boolean {
  return blocks.length === 0;
}

/**
 * Converts stored blocks into the value BlockNote's `useCreateBlockNote`
 * expects for `initialContent`. An empty document is represented as
 * `undefined` rather than `[]` — BlockNote requires at least one block and
 * creates its own default empty paragraph when `initialContent` is
 * omitted, which is the correct behavior for a brand-new Phase 1 page
 * that has never been edited in the block editor.
 */
export function toInitialBlocks(blocks: EditorBlock[]): EditorBlock[] | undefined {
  return isEmptyStoredDocument(blocks) ? undefined : blocks;
}

/** Serializes blocks for storage. Centralized so nothing else calls `JSON.stringify` on editor content directly. */
export function serializeBlocks(blocks: EditorBlock[]): string {
  return JSON.stringify(blocks);
}

export { EMPTY_PAGE_CONTENT_JSON };

type InlineNode = {
  type?: unknown;
  text?: unknown;
  content?: unknown;
};

function extractInlineText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const node of content as InlineNode[]) {
    if (node == null || typeof node !== "object") continue;
    if (typeof node.text === "string") {
      parts.push(node.text);
    } else if (Array.isArray(node.content)) {
      // Links and other wrapper inline nodes nest their text in `content`.
      parts.push(extractInlineText(node.content));
    }
  }
  return parts.join("");
}

/**
 * Extracts plain, readable text from a block tree for `page_contents.plain_text`
 * (future FTS5 search input — not implemented in Phase 2A). Blocks are
 * separated by newlines; nested children are appended after their parent's
 * own text, also newline-separated. No BlockNote metadata (ids, types,
 * props, styles) or JSON is ever included in the output.
 */
export function extractPlainText(blocks: EditorBlock[]): string {
  const lines: string[] = [];

  const visit = (block: EditorBlock): void => {
    const b = block as unknown as { content?: unknown; children?: unknown };
    const text = extractInlineText(b.content);
    if (text.length > 0) lines.push(text);
    if (Array.isArray(b.children)) {
      for (const child of b.children as EditorBlock[]) visit(child);
    }
  };

  for (const block of blocks) visit(block);

  return lines.join("\n");
}
