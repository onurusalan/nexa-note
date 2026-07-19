import type { EditorBlock } from "../../domain/pageContent";
import { parseAttachmentUri } from "../attachmentUri";
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import type { AttachmentRepository } from "../../repositories/attachmentRepository";
import type { WhiteboardRepository } from "../../repositories/whiteboardRepository";

/**
 * Builds the JSON "draw plan" the Rust `page_to_pdf` command lays out
 * into real PDF pages (`src-tauri/src/document_tools/page_to_pdf.rs`).
 * The block model and attachment/whiteboard resolution logic already
 * live here in TypeScript (the same repositories every other page
 * feature already uses) — Rust only ever receives already-resolved
 * text runs and raw image bytes, never a block tree or a database
 * query of its own. See docs/PAGE_TO_PDF_EXPORT.md.
 */

export interface PdfRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  link?: string;
}

export type PdfDrawOp =
  | { type: "heading"; level: number; runs: PdfRun[] }
  | { type: "paragraph"; runs: PdfRun[] }
  | { type: "bullet"; depth: number; runs: PdfRun[] }
  | { type: "numbered"; depth: number; number: number; runs: PdfRun[] }
  | { type: "checklist"; depth: number; checked: boolean; runs: PdfRun[] }
  | { type: "quote"; runs: PdfRun[] }
  | { type: "code"; lines: string[] }
  | { type: "table"; rows: PdfRun[][][] }
  | { type: "divider" }
  | { type: "image"; bytes: number[] }
  | { type: "reference"; label: string };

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

function inlineToRuns(nodes: unknown): PdfRun[] {
  if (!Array.isArray(nodes)) return [];
  const runs: PdfRun[] = [];
  for (const node of nodes as InlineNode[]) {
    if (node.type === "link") {
      for (const inner of inlineToRuns(node.content)) {
        runs.push({ ...inner, link: node.href ?? "" });
      }
      continue;
    }
    const text = node.text ?? "";
    if (text.length === 0) continue;
    runs.push({
      text,
      bold: node.styles?.bold === true,
      italic: node.styles?.italic === true,
      code: node.styles?.code === true,
    });
  }
  return runs;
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

function fileLabel(props: Record<string, unknown> | undefined, kind: string): string {
  const name = typeof props?.name === "string" && props.name ? props.name : null;
  const caption = typeof props?.caption === "string" && props.caption ? props.caption : null;
  if (!name && !caption) return `[${kind}]`;
  return `[${kind}: ${[name, caption].filter(Boolean).join(" — ")}]`;
}

async function resolveImageBytes(
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
): Promise<Map<string, number[]>> {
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

  const result = new Map<string, number[]>();
  await Promise.all(
    Array.from(ids).map(async (id) => {
      try {
        const attachment = await attachmentRepository.getAttachmentById(id);
        const url = await resolveAttachmentDisplayUrl(attachment.relativePath);
        const response = await fetch(url);
        const buffer = await response.arrayBuffer();
        result.set(id, Array.from(new Uint8Array(buffer)));
      } catch {
        // Missing/broken attachment — the export simply omits that image.
      }
    }),
  );
  return result;
}

/** Base64 `data:image/...` thumbnail bytes, decoded to a raw byte array for the Rust image XObject embedder. */
function dataUrlToBytes(dataUrl: string): number[] | null {
  const match = /^data:[^;]+;base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    const binary = atob(match[1]);
    const bytes = new Array<number>(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function resolveWhiteboardThumbnails(
  blocks: EditorBlock[],
  whiteboardRepository: WhiteboardRepository,
): Promise<Map<string, { title: string; thumbnail: number[] | null }>> {
  const ids = new Set<string>();
  const collect = (list: EditorBlock[]) => {
    for (const block of list) {
      const b = asBlockRecord(block);
      if (b.type === "whiteboardNote" && typeof b.props?.whiteboardId === "string" && b.props.whiteboardId) {
        ids.add(b.props.whiteboardId);
      }
      if (Array.isArray(b.children)) collect(b.children as EditorBlock[]);
    }
  };
  collect(blocks);

  const result = new Map<string, { title: string; thumbnail: number[] | null }>();
  await Promise.all(
    Array.from(ids).map(async (id) => {
      try {
        const whiteboard = await whiteboardRepository.getWhiteboardById(id);
        const thumbnail = whiteboard.thumbnailDataUrl ? dataUrlToBytes(whiteboard.thumbnailDataUrl) : null;
        result.set(id, { title: whiteboard.title, thumbnail });
      } catch {
        // Deleted/missing whiteboard — falls back to a plain reference line.
      }
    }),
  );
  return result;
}

/** Tracks a running counter per (depth, list-kind) so consecutive numbered-list items render "1.", "2.", "3." — reset whenever a different block type interrupts the run at that depth. */
class NumberedListCounter {
  private counts = new Map<number, number>();

  next(depth: number): number {
    const count = (this.counts.get(depth) ?? 0) + 1;
    this.counts.set(depth, count);
    return count;
  }

  reset(depth: number): void {
    this.counts.delete(depth);
  }
}

function blockToOps(
  block: EditorBlock,
  depth: number,
  counter: NumberedListCounter,
  imageBytes: Map<string, number[]>,
  whiteboards: Map<string, { title: string; thumbnail: number[] | null }>,
  ops: PdfDrawOp[],
): void {
  const b = asBlockRecord(block);
  const type = b.type;

  if (type !== "numberedListItem") counter.reset(depth);

  switch (type) {
    case "heading": {
      const level = Math.min(Math.max(Number(b.props?.level) || 1, 1), 3);
      ops.push({ type: "heading", level, runs: inlineToRuns(b.content) });
      break;
    }
    case "bulletListItem":
      ops.push({ type: "bullet", depth, runs: inlineToRuns(b.content) });
      break;
    case "numberedListItem":
      ops.push({ type: "numbered", depth, number: counter.next(depth), runs: inlineToRuns(b.content) });
      break;
    case "checkListItem":
      ops.push({
        type: "checklist",
        depth,
        checked: b.props?.checked === true,
        runs: inlineToRuns(b.content),
      });
      break;
    case "toggleListItem":
      ops.push({ type: "bullet", depth, runs: inlineToRuns(b.content) });
      break;
    case "quote":
      ops.push({ type: "quote", runs: inlineToRuns(b.content) });
      break;
    case "codeBlock": {
      const text = Array.isArray(b.content)
        ? (b.content as InlineNode[]).map((n) => n.text ?? "").join("")
        : "";
      ops.push({ type: "code", lines: text.split("\n") });
      break;
    }
    case "divider":
      ops.push({ type: "divider" });
      break;
    case "table": {
      const rows = tableRows(b.content).map((row) =>
        (row.cells ?? []).map((cell) => inlineToRuns(tableCellInline(cell))),
      );
      if (rows.length > 0) ops.push({ type: "table", rows });
      break;
    }
    case "image": {
      const url = typeof b.props?.url === "string" ? b.props.url : "";
      const id = parseAttachmentUri(url);
      const bytes = id ? imageBytes.get(id) : undefined;
      if (bytes) {
        ops.push({ type: "image", bytes });
      } else {
        ops.push({ type: "reference", label: "[Image unavailable]" });
      }
      break;
    }
    case "pdf":
      ops.push({ type: "reference", label: fileLabel(b.props, "PDF") });
      break;
    case "genericFile":
      ops.push({ type: "reference", label: fileLabel(b.props, "File") });
      break;
    case "audioNote":
      ops.push({ type: "reference", label: fileLabel(b.props, "Audio") });
      break;
    case "whiteboardNote": {
      const whiteboardId = typeof b.props?.whiteboardId === "string" ? b.props.whiteboardId : "";
      const entry = whiteboardId ? whiteboards.get(whiteboardId) : undefined;
      if (entry?.thumbnail) {
        ops.push({ type: "reference", label: `[Whiteboard: ${entry.title}]` });
        ops.push({ type: "image", bytes: entry.thumbnail });
      } else {
        ops.push({ type: "reference", label: entry ? `[Whiteboard: ${entry.title}]` : "[Whiteboard]" });
      }
      break;
    }
    default: {
      const runs = inlineToRuns(b.content);
      if (runs.length > 0) ops.push({ type: "paragraph", runs });
    }
  }

  const children = Array.isArray(b.children) ? (b.children as EditorBlock[]) : [];
  if (children.length > 0) {
    const childCounter = new NumberedListCounter();
    for (const child of children) {
      blockToOps(child, depth + 1, childCounter, imageBytes, whiteboards, ops);
    }
  }
}

export async function buildPdfDrawPlan(
  blocks: EditorBlock[],
  attachmentRepository: AttachmentRepository,
  whiteboardRepository: WhiteboardRepository,
): Promise<PdfDrawOp[]> {
  const [imageBytes, whiteboards] = await Promise.all([
    resolveImageBytes(blocks, attachmentRepository),
    resolveWhiteboardThumbnails(blocks, whiteboardRepository),
  ]);
  const ops: PdfDrawOp[] = [];
  const counter = new NumberedListCounter();
  for (const block of blocks) {
    blockToOps(block, 0, counter, imageBytes, whiteboards, ops);
  }
  return ops;
}
