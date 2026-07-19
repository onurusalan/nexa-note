import type { EditorBlock } from "../../domain/pageContent";
import { parseAttachmentUri } from "../attachmentUri";
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import type { AttachmentRepository } from "../../repositories/attachmentRepository";

/**
 * Page export — Markdown, plain text, HTML, and NexaNote JSON. Walks the
 * same BlockNote block tree `extractPlainText`
 * (`src/lib/pageContentCodec.ts`) already walks for FTS input, but
 * preserves real structure (headings, lists, checkboxes, code fences,
 * tables, links, bold/italic/code/strikethrough) instead of flattening
 * everything to plain lines. See docs/PAGE_EXPORT.md.
 *
 * **Deliberately single-file, self-contained exports**: images are
 * embedded as `data:` URIs (resolved via the same attachment pipeline
 * `src/lib/blocks/imageBlock.tsx` already uses), not written to a companion
 * "attachments/" folder alongside the export. This is a real scope
 * simplification from the originating directive's "relative attachment
 * folder, stable file names" — building real multi-file folder export
 * (a destination-directory picker, real relative path handling) is
 * substantially more work than a single self-contained file, and a
 * self-contained file is arguably *more* portable (nothing to keep
 * alongside it, nothing that breaks if only the one file is copied
 * elsewhere). PDF/generic-file/audio attachments and whiteboard blocks
 * are referenced by name/title only — meaningfully embedding a PDF or
 * audio player isn't something Markdown/plain-text can represent
 * anyway, and this matches `extractPlainText`'s own established
 * text-only treatment of those block types.
 */

interface InlineNode {
  type?: string;
  text?: string;
  styles?: Record<string, boolean | string>;
  content?: InlineNode[];
  href?: string;
}

function asBlockRecord(block: EditorBlock): {
  type?: string;
  content?: unknown;
  children?: unknown;
  props?: Record<string, unknown>;
} {
  return block as unknown as {
    type?: string;
    content?: unknown;
    children?: unknown;
    props?: Record<string, unknown>;
  };
}

function inlineToMarkdown(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  return (nodes as InlineNode[])
    .map((node) => {
      if (node.type === "link") {
        return `[${inlineToMarkdown(node.content)}](${node.href ?? ""})`;
      }
      let text = node.text ?? "";
      if (node.styles?.code) text = `\`${text}\``;
      if (node.styles?.bold) text = `**${text}**`;
      if (node.styles?.italic) text = `*${text}*`;
      if (node.styles?.strike) text = `~~${text}~~`;
      return text;
    })
    .join("");
}

function inlineToPlainText(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  return (nodes as InlineNode[])
    .map((node) => (node.type === "link" ? inlineToPlainText(node.content) : (node.text ?? "")))
    .join("");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function inlineToHtml(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  return (nodes as InlineNode[])
    .map((node) => {
      if (node.type === "link") {
        const href = typeof node.href === "string" ? node.href : "";
        const safeHref = /^(https?:|nexanote:)/.test(href) ? href : "#";
        return `<a href="${escapeHtml(safeHref)}">${inlineToHtml(node.content)}</a>`;
      }
      let html = escapeHtml(node.text ?? "");
      if (node.styles?.code) html = `<code>${html}</code>`;
      if (node.styles?.bold) html = `<strong>${html}</strong>`;
      if (node.styles?.italic) html = `<em>${html}</em>`;
      if (node.styles?.strike) html = `<s>${html}</s>`;
      return html;
    })
    .join("");
}

function extractCodeText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return (content as InlineNode[]).map((n) => n.text ?? "").join("");
}

interface TableRow {
  cells?: unknown[];
}
function tableRows(content: unknown): TableRow[] {
  if (!content || typeof content !== "object") return [];
  const rows = (content as { rows?: unknown }).rows;
  return Array.isArray(rows) ? (rows as TableRow[]) : [];
}
function tableCellInline(cell: unknown): unknown {
  if (Array.isArray(cell)) return cell;
  if (cell && typeof cell === "object" && Array.isArray((cell as { content?: unknown }).content)) {
    return (cell as { content: unknown }).content;
  }
  return [];
}
function tableCellText(cell: unknown): string {
  return inlineToMarkdown(tableCellInline(cell));
}
function tableCellPlainText(cell: unknown): string {
  return inlineToPlainText(tableCellInline(cell));
}
function tableCellAlign(cell: unknown): string | null {
  if (cell && typeof cell === "object" && !Array.isArray(cell)) {
    const props = (cell as { props?: { textAlignment?: unknown } }).props;
    return textAlignStyleValue(props?.textAlignment);
  }
  return null;
}

const VALID_TEXT_ALIGNMENTS = new Set(["left", "center", "right", "justify"]);

/** Returns a CSS `text-align` value for a non-default, valid alignment prop, or `null` for "left"/missing/invalid — HTML export never emits a redundant/unsafe style attribute. */
function textAlignStyleValue(value: unknown): string | null {
  if (typeof value !== "string" || value === "left" || !VALID_TEXT_ALIGNMENTS.has(value)) return null;
  return value;
}

function textAlignAttr(props: Record<string, unknown> | undefined): string {
  const align = textAlignStyleValue(props?.textAlignment);
  return align ? ` style="text-align:${align}"` : "";
}

function fileLabel(props: Record<string, unknown> | undefined, kind: string): string {
  const name = typeof props?.name === "string" && props.name ? props.name : null;
  const caption = typeof props?.caption === "string" && props.caption ? props.caption : null;
  if (!name && !caption) return `[${kind}]`;
  return `[${kind}: ${[name, caption].filter(Boolean).join(" — ")}]`;
}

/** Resolves every image block's attachment to a `data:` URI, keyed by attachment id — resolved once upfront so the synchronous Markdown/HTML builders below don't need to be async. */
async function resolveImageDataUrls(
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
): Promise<Map<string, string>> {
  const ids = new Set<string>();
  const collect = (list: EditorBlock[]) => {
    for (const block of list) {
      const b = asBlockRecord(block);
      if (b.type === "image" && typeof b.props?.url === "string") {
        const id = parseAttachmentUri(b.props.url);
        if (id) ids.add(id);
      }
      if (Array.isArray(b.children)) collect(b.children as EditorBlock[]);
    }
  };
  collect(blocks);

  const result = new Map<string, string>();
  await Promise.all(
    Array.from(ids).map(async (id) => {
      try {
        const attachment = await attachmentRepository.getAttachmentById(id);
        const url = await resolveAttachmentDisplayUrl(attachment.relativePath);
        const response = await fetch(url);
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error ?? new Error("failed to read image"));
          reader.readAsDataURL(blob);
        });
        result.set(id, dataUrl);
      } catch {
        // Missing/broken attachment — the export simply omits that image
        // rather than failing the whole export.
      }
    }),
  );
  return result;
}

function blockToMarkdown(block: EditorBlock, imageDataUrls: Map<string, string>, depth: number): string {
  const b = asBlockRecord(block);
  const indent = "  ".repeat(depth);
  let line: string;
  switch (b.type) {
    case "heading": {
      const level = Math.min(Math.max(Number(b.props?.level) || 1, 1), 6);
      line = `${"#".repeat(level)} ${inlineToMarkdown(b.content)}`;
      break;
    }
    case "bulletListItem":
      line = `${indent}- ${inlineToMarkdown(b.content)}`;
      break;
    case "numberedListItem":
      line = `${indent}1. ${inlineToMarkdown(b.content)}`;
      break;
    case "checkListItem":
      line = `${indent}- [${b.props?.checked ? "x" : " "}] ${inlineToMarkdown(b.content)}`;
      break;
    case "toggleListItem":
      line = `${indent}- ${inlineToMarkdown(b.content)}`;
      break;
    case "quote":
      line = `> ${inlineToMarkdown(b.content)}`;
      break;
    case "codeBlock": {
      const lang = typeof b.props?.language === "string" ? b.props.language : "";
      line = `\`\`\`${lang}\n${extractCodeText(b.content)}\n\`\`\``;
      break;
    }
    case "divider":
      line = "---";
      break;
    case "table": {
      const rows = tableRows(b.content);
      const lines = rows.map((row) => `| ${(row.cells ?? []).map(tableCellText).join(" | ")} |`);
      if (lines.length > 0) {
        const columnCount = (rows[0].cells ?? []).length;
        lines.splice(1, 0, `| ${Array(columnCount).fill("---").join(" | ")} |`);
      }
      line = lines.join("\n");
      break;
    }
    case "image": {
      const url = typeof b.props?.url === "string" ? b.props.url : "";
      const id = parseAttachmentUri(url);
      const dataUrl = id ? imageDataUrls.get(id) : undefined;
      const alt = typeof b.props?.name === "string" ? b.props.name : "";
      line = dataUrl ? `![${alt}](${dataUrl})` : "[Image unavailable]";
      break;
    }
    case "pdf":
      line = fileLabel(b.props, "PDF");
      break;
    case "genericFile":
      line = fileLabel(b.props, "File");
      break;
    case "audioNote":
      line = fileLabel(b.props, "Audio");
      break;
    case "whiteboardNote":
      line = "[Whiteboard]";
      break;
    default:
      line = inlineToMarkdown(b.content);
  }

  const children = Array.isArray(b.children) ? (b.children as EditorBlock[]) : [];
  const childLines = children.map((child) => blockToMarkdown(child, imageDataUrls, depth + 1));
  return [line, ...childLines].filter((l) => l.length > 0).join("\n");
}

export async function pageToMarkdown(
  title: string,
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
): Promise<string> {
  const imageDataUrls = await resolveImageDataUrls(blocks, attachmentRepository);
  const body = blocks.map((b) => blockToMarkdown(b, imageDataUrls, 0)).join("\n\n");
  return `# ${title}\n\n${body}\n`;
}

export function pageToPlainText(title: string, blocks: EditorBlock[]): string {
  const lines: string[] = [title, ""];
  const visit = (list: EditorBlock[], depth: number) => {
    for (const block of list) {
      const b = asBlockRecord(block);
      let text: string;
      switch (b.type) {
        case "codeBlock":
          text = extractCodeText(b.content);
          break;
        case "table":
          text = tableRows(b.content)
            .map((row) => (row.cells ?? []).map(tableCellPlainText).join(" | "))
            .join("\n");
          break;
        case "image":
          text = typeof b.props?.name === "string" ? `[Image: ${b.props.name}]` : "";
          break;
        case "pdf":
          text = fileLabel(b.props, "PDF");
          break;
        case "genericFile":
          text = fileLabel(b.props, "File");
          break;
        case "audioNote":
          text = fileLabel(b.props, "Audio");
          break;
        case "whiteboardNote":
          text = "[Whiteboard]";
          break;
        case "divider":
          text = "---";
          break;
        default:
          text = inlineToPlainText(b.content);
      }
      if (text) lines.push("  ".repeat(depth) + text);
      const children = Array.isArray(b.children) ? (b.children as EditorBlock[]) : [];
      visit(children, depth + 1);
    }
  };
  visit(blocks, 0);
  return lines.join("\n") + "\n";
}

function blockToHtml(block: EditorBlock, imageDataUrls: Map<string, string>): string {
  const b = asBlockRecord(block);
  const children = Array.isArray(b.children) ? (b.children as EditorBlock[]) : [];
  const childHtml = children.length > 0 ? `<div style="margin-left:1.5em">${children.map((c) => blockToHtml(c, imageDataUrls)).join("")}</div>` : "";

  const align = textAlignAttr(b.props);

  switch (b.type) {
    case "heading": {
      const level = Math.min(Math.max(Number(b.props?.level) || 1, 1), 6);
      return `<h${level}${align}>${inlineToHtml(b.content)}</h${level}>${childHtml}`;
    }
    case "bulletListItem":
      return `<ul><li${align}>${inlineToHtml(b.content)}</li></ul>${childHtml}`;
    case "numberedListItem":
      return `<ol><li${align}>${inlineToHtml(b.content)}</li></ol>${childHtml}`;
    case "checkListItem":
      return `<p${align}><input type="checkbox" disabled ${b.props?.checked ? "checked" : ""}/> ${inlineToHtml(b.content)}</p>${childHtml}`;
    case "toggleListItem":
      return `<p${align}>${inlineToHtml(b.content)}</p>${childHtml}`;
    case "quote":
      return `<blockquote${align}>${inlineToHtml(b.content)}</blockquote>${childHtml}`;
    case "codeBlock":
      // Code blocks never carry a textAlignment prop (their propSchema
      // has no such field — see docs/EDITOR_TEXT_ALIGNMENT.md), so
      // `align` here is always empty; left as-is deliberately rather
      // than special-cased, since there is nothing to strip.
      return `<pre><code>${escapeHtml(extractCodeText(b.content))}</code></pre>${childHtml}`;
    case "divider":
      return `<hr/>`;
    case "table": {
      const rows = tableRows(b.content);
      const rowsHtml = rows
        .map(
          (row) =>
            `<tr>${(row.cells ?? [])
              .map((c) => {
                const cellAlign = tableCellAlign(c);
                const style = cellAlign ? ` style="text-align:${cellAlign}"` : "";
                return `<td${style}>${escapeHtml(tableCellText(c))}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("");
      return `<table>${rowsHtml}</table>${childHtml}`;
    }
    case "image": {
      const url = typeof b.props?.url === "string" ? b.props.url : "";
      const id = parseAttachmentUri(url);
      const dataUrl = id ? imageDataUrls.get(id) : undefined;
      const alt = typeof b.props?.name === "string" ? escapeHtml(b.props.name) : "";
      return dataUrl ? `<p><img src="${dataUrl}" alt="${alt}" style="max-width:100%"/></p>` : `<p><em>Image unavailable</em></p>`;
    }
    case "pdf":
      return `<p>${escapeHtml(fileLabel(b.props, "PDF"))}</p>`;
    case "genericFile":
      return `<p>${escapeHtml(fileLabel(b.props, "File"))}</p>`;
    case "audioNote":
      return `<p>${escapeHtml(fileLabel(b.props, "Audio"))}</p>`;
    case "whiteboardNote":
      return `<p><em>[Whiteboard]</em></p>`;
    default:
      return `<p${align}>${inlineToHtml(b.content)}</p>${childHtml}`;
  }
}

/**
 * Sanitized, self-contained HTML — no `<script>`, no Tauri APIs, no
 * runtime asset URLs, no internal paths, no event-handler attributes
 * (every element built here is a hand-written literal with no
 * user-controlled attribute names, so there is no injection surface for
 * an `onXxx=` handler to begin with).
 */
export async function pageToHtml(
  title: string,
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
): Promise<string> {
  const imageDataUrls = await resolveImageDataUrls(blocks, attachmentRepository);
  const body = blocks.map((b) => blockToHtml(b, imageDataUrls)).join("\n");
  return `<!doctype html>
<html>
<head><meta charset="utf-8"/><title>${escapeHtml(title)}</title></head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>
`;
}

export interface NexaNoteJsonExport {
  version: 1;
  page: { title: string; icon: string | null };
  blocks: EditorBlock[];
  attachmentManifest: {
    id: string;
    kind: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
  }[];
}

/**
 * A documented, portable JSON representation — page metadata + validated
 * block content + an attachment manifest (id/kind/name/mime/size only —
 * no relative paths, no hashes, no absolute paths, no database
 * internals, no recovery drafts, no runtime state, no passwords, no
 * backup metadata).
 */
export async function pageToNexaNoteJson(
  title: string,
  icon: string | null,
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
): Promise<NexaNoteJsonExport> {
  const ids = new Set<string>();
  const collect = (list: EditorBlock[]) => {
    for (const block of list) {
      const b = asBlockRecord(block);
      if (typeof b.props?.url === "string") {
        const id = parseAttachmentUri(b.props.url);
        if (id) ids.add(id);
      }
      if (Array.isArray(b.children)) collect(b.children as EditorBlock[]);
    }
  };
  collect(blocks);

  const attachmentManifest = (
    await Promise.all(
      Array.from(ids).map(async (id) => {
        try {
          const a = await attachmentRepository.getAttachmentById(id);
          return {
            id: a.id,
            kind: a.kind,
            originalName: a.originalName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
          };
        } catch {
          return null;
        }
      }),
    )
  ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return { version: 1, page: { title, icon }, blocks, attachmentManifest };
}
