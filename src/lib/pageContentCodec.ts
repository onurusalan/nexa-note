import {
  EMPTY_PAGE_CONTENT_JSON,
  PAGE_CONTENT_SCHEMA_VERSION,
  storedBlocksSchema,
  type EditorBlock,
} from "../domain/pageContent";
import { InvalidContentError, UnsupportedSchemaVersionError } from "../domain/errors";
import { isAttachmentUri } from "./attachmentUri";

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

/**
 * Schemes allowed for a link's `href`. Deliberately an allow-list, not a
 * deny-list — `javascript:`/`data:`/anything else unrecognized is
 * rejected by default rather than requiring this list to be kept in sync
 * with every dangerous scheme that might ever be invented.
 */
const ALLOWED_LINK_SCHEMES = ["http:", "https:", "mailto:"];

function isSafeLinkHref(href: string): boolean {
  try {
    // A base is required to parse scheme-relative/relative strings the
    // same way a browser would; only the resulting protocol is checked.
    const url = new URL(href, "http://localhost");
    return ALLOWED_LINK_SCHEMES.includes(url.protocol);
  } catch {
    return false;
  }
}

/**
 * Recursively strips any link's `href` that isn't `http:`/`https:`/
 * `mailto:` (e.g. `javascript:`, `data:`) before content is serialized
 * for storage — see docs/EDITOR_ARCHITECTURE.md "Link Safety". Applied
 * unconditionally inside `serializeBlocks`, so it can't be bypassed by
 * any editor interaction that produces a link (toolbar, paste, slash
 * menu) — a link with a rejected scheme is converted to plain text (its
 * inner text content is kept, only the `href`/link wrapper is removed),
 * never silently dropped.
 */
function sanitizeInlineContent(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  const result: unknown[] = [];
  for (const node of content) {
    if (node && typeof node === "object" && (node as { type?: unknown }).type === "link") {
      const linkNode = node as { href?: unknown; content?: unknown };
      if (typeof linkNode.href === "string" && isSafeLinkHref(linkNode.href)) {
        result.push(node);
      } else {
        // Unsafe/malformed href: keep the visible text, drop the link wrapper.
        const inner = sanitizeInlineContent(linkNode.content);
        if (Array.isArray(inner)) result.push(...inner);
      }
    } else {
      result.push(node);
    }
  }
  return result;
}

/**
 * An `image` block's `url` prop must always be either empty or a valid
 * `nexanote://attachment/<uuid>` reference — never an http(s)/data/blob/
 * file/javascript URL. Applied at save time (mirrors link-scheme
 * sanitization above) as defense in depth: BlockNote's own image block
 * only ever gets a URL from `importAttachmentFile`'s return value (see
 * `src/lib/attachments/attachmentService.ts`), so a rejected value here
 * would mean tampered/corrupted state, not normal use. An image with a
 * rejected URL is reset to the empty/"idle" state (matching how the
 * custom image block already renders an empty `url`) rather than being
 * dropped from the document entirely.
 */
/**
 * Shared by `image`/`pdf`/`genericFile` blocks: `url` must always be
 * either empty or a valid `nexanote://attachment/<uuid>` reference — never
 * an http(s)/data/blob/file/javascript URL. Applied at save time (mirrors
 * link-scheme sanitization above) as defense in depth: every one of these
 * blocks only ever gets a URL from `importAttachmentFile`'s return value
 * (see `src/lib/attachments/attachmentService.ts`), so a rejected value
 * here would mean tampered/corrupted state, not normal use. A rejected URL
 * is reset to the empty/"idle" state (matching how each block already
 * renders an empty `url`) rather than dropping the block from the
 * document entirely.
 */
function sanitizeAttachmentBlockProps(props: unknown): unknown {
  if (!props || typeof props !== "object") return props;
  const p = props as { url?: unknown };
  if (typeof p.url === "string" && p.url.length > 0 && !isAttachmentUri(p.url)) {
    return { ...p, url: "", name: "" };
  }
  return props;
}

const ATTACHMENT_BLOCK_TYPES = new Set(["image", "pdf", "genericFile", "audioNote"]);

/** A `pdf` block's `displayMode` must be `"card"` or `"embedded"` — any other stored value (corrupted content, a future rollback) falls back to `"card"`, the safer/lighter-weight default, rather than being trusted as-is. */
function sanitizePdfBlockProps(props: unknown): unknown {
  const sanitized = sanitizeAttachmentBlockProps(props) as { displayMode?: unknown; initialFitMode?: unknown } | null;
  if (!sanitized || typeof sanitized !== "object") return sanitized;
  const displayMode = sanitized.displayMode === "embedded" ? "embedded" : "card";
  const initialFitMode = sanitized.initialFitMode === "page" ? "page" : "width";
  return { ...sanitized, displayMode, initialFitMode };
}

const VALID_TEXT_ALIGNMENTS = new Set(["left", "center", "right", "justify"]);

/**
 * `props.textAlignment` (BlockNote's own `defaultProps.textAlignment`,
 * present on paragraph/heading/list/quote/table-cell blocks) must
 * always be one of `left`/`center`/`right`/`justify` — any other stored
 * value (corrupted content, a future rollback, a hand-edited backup
 * restored) falls back to `left`, BlockNote's own default, rather than
 * being trusted as-is. See docs/EDITOR_TEXT_ALIGNMENT.md "Codec
 * Validation".
 */
function sanitizeTextAlignment(props: unknown): unknown {
  if (!props || typeof props !== "object") return props;
  const p = props as { textAlignment?: unknown };
  if (p.textAlignment !== undefined && !VALID_TEXT_ALIGNMENTS.has(p.textAlignment as string)) {
    return { ...p, textAlignment: "left" };
  }
  return props;
}

/**
 * A `table` block's `content` is `{ type: "tableContent", rows: [{ cells:
 * [...] }] }`, not an inline-content array — `sanitizeInlineContent`
 * short-circuits on anything that isn't an array (returning it
 * unchanged), so table cells need their own walk or an unsafe link
 * (e.g. `javascript:`) pasted into a cell would never be stripped. Each
 * cell is either a raw inline-content array or a `{ type: "tableCell",
 * content: [...] }` wrapper (see `extractTableCellText`'s doc comment for
 * the same shape) — both are sanitized in place, structure preserved.
 * Cell-level `props.textAlignment` is validated the same way block-level
 * alignment is (see `sanitizeTextAlignment`).
 */
function sanitizeTableContent(content: unknown): unknown {
  if (!content || typeof content !== "object") return content;
  const table = content as { rows?: unknown };
  if (!Array.isArray(table.rows)) return content;
  const rows = table.rows.map((row) => {
    const r = row as { cells?: unknown };
    if (!Array.isArray(r.cells)) return row;
    const cells = r.cells.map((cell) => {
      if (Array.isArray(cell)) return sanitizeInlineContent(cell);
      if (cell && typeof cell === "object" && Array.isArray((cell as { content?: unknown }).content)) {
        const c = cell as { content: unknown; props?: unknown };
        return {
          ...cell,
          content: sanitizeInlineContent(c.content),
          ...(c.props !== undefined ? { props: sanitizeTextAlignment(c.props) } : {}),
        };
      }
      return cell;
    });
    return { ...r, cells };
  });
  return { ...table, rows };
}

function sanitizeBlocks(blocks: EditorBlock[]): EditorBlock[] {
  return blocks.map((block) => {
    const b = block as unknown as { type?: unknown; content?: unknown; children?: unknown; props?: unknown };
    const type = typeof b.type === "string" ? b.type : undefined;
    return {
      ...block,
      ...(type === "table"
        ? { content: sanitizeTableContent(b.content) }
        : b.content !== undefined
          ? { content: sanitizeInlineContent(b.content) }
          : {}),
      ...(type === "pdf"
        ? { props: sanitizePdfBlockProps(b.props) }
        : type && ATTACHMENT_BLOCK_TYPES.has(type)
          ? { props: sanitizeAttachmentBlockProps(b.props) }
          : b.props !== undefined
            ? { props: sanitizeTextAlignment(b.props) }
            : {}),
      ...(Array.isArray(b.children)
        ? { children: sanitizeBlocks(b.children as EditorBlock[]) }
        : {}),
    } as EditorBlock;
  });
}

/**
 * Serializes blocks for storage. Centralized so nothing else calls
 * `JSON.stringify` on editor content directly, and so link-scheme
 * sanitization (see `sanitizeBlocks` above) always runs before content is
 * persisted.
 */
export function serializeBlocks(blocks: EditorBlock[]): string {
  return JSON.stringify(sanitizeBlocks(blocks));
}

export { EMPTY_PAGE_CONTENT_JSON };

type InlineNode = {
  type?: unknown;
  text?: unknown;
  content?: unknown;
};

/** A table cell's content is either a raw inline-content array, or (rarely) a `{ type: "tableCell", content: [...] }` wrapper — see BlockNote's `TableContent` type. Both shapes are handled the same way once unwrapped to the inline array. */
function extractTableCellText(cell: unknown): string {
  if (Array.isArray(cell)) return extractInlineText(cell);
  if (cell && typeof cell === "object" && Array.isArray((cell as { content?: unknown }).content)) {
    return extractInlineText((cell as { content: unknown }).content);
  }
  return "";
}

/**
 * A `table` block's `content` is `{ type: "tableContent", rows: [{ cells:
 * [...] }] }` — not an inline-content array — so it needs its own walk
 * rather than falling through to `extractInlineText` (which would
 * silently produce no text at all for it, since `Array.isArray` on a
 * `tableContent` object is false). Each row becomes one line, cells
 * joined with " | " — a deterministic, predictable separator, not an
 * attempt at faithful Markdown-table formatting.
 */
function extractTableText(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  const rows = (content as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return "";
  const lines: string[] = [];
  for (const row of rows) {
    const cells = (row as { cells?: unknown })?.cells;
    if (!Array.isArray(cells)) continue;
    const cellTexts = cells.map(extractTableCellText).filter((text) => text.length > 0);
    if (cellTexts.length > 0) lines.push(cellTexts.join(" | "));
  }
  return lines.join("\n");
}

/** Exported for `src/lib/editor/tableOfContents.ts`, which needs the same inline-text-flattening rule for heading text — never duplicated. */
export function extractInlineText(content: unknown): string {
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
 *
 * Image/PDF/generic-file blocks (`content: "none"` — no inline text at
 * all) contribute a deterministic line built from their original filename
 * and `caption` (when present) — never the attachment UUID, relative
 * path, hash, or resolved asset URL, and never a PDF's extracted document
 * text (see docs/PDF_ARCHITECTURE.md "Plain-Text Extraction"). An image
 * contributes only its caption (unchanged from Phase 2C1, see
 * docs/EDITOR_ARCHITECTURE.md "Plain-Text Extraction (Images)"); a PDF or
 * generic file contributes `"[PDF: <name> — <caption>]"` /
 * `"[File: <name> — <caption>]"` (the caption segment omitted entirely
 * when there is no caption), so a page's plain-text form still gives some
 * signal about which files it references without leaking anything
 * filesystem-related.
 */
export function extractPlainText(blocks: EditorBlock[]): string {
  const lines: string[] = [];

  const visit = (block: EditorBlock): void => {
    const b = block as unknown as {
      type?: unknown;
      content?: unknown;
      children?: unknown;
      props?: { caption?: unknown; name?: unknown };
    };
    if (b.type === "image") {
      if (typeof b.props?.caption === "string" && b.props.caption.length > 0) {
        lines.push(b.props.caption);
      }
    } else if (b.type === "pdf" || b.type === "genericFile" || b.type === "audioNote") {
      const name = typeof b.props?.name === "string" && b.props.name.length > 0 ? b.props.name : null;
      const caption = typeof b.props?.caption === "string" && b.props.caption.length > 0 ? b.props.caption : null;
      if (name || caption) {
        const label = b.type === "pdf" ? "PDF" : b.type === "audioNote" ? "Audio" : "File";
        const body = [name, caption].filter((part): part is string => part !== null).join(" — ");
        lines.push(`[${label}: ${body}]`);
      }
      // No approved-transcript line yet — transcription isn't implemented
      // this session (see docs/AUDIO_NOTES_ARCHITECTURE.md "Transcription
      // Status"). When it ships, an approved transcript's text is
      // appended as a second line here, exactly like this comment's
      // sibling case — never a partial/failed/discarded transcript.
    } else if (b.type === "table") {
      const text = extractTableText(b.content);
      if (text.length > 0) lines.push(text);
    } else {
      const text = extractInlineText(b.content);
      if (text.length > 0) lines.push(text);
    }
    if (Array.isArray(b.children)) {
      for (const child of b.children as EditorBlock[]) visit(child);
    }
  };

  for (const block of blocks) visit(block);

  return lines.join("\n");
}
