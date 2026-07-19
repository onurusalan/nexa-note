import { describe, expect, it } from "vitest";
import { buildPdfDrawPlan } from "../pdfDrawPlan";
import type { EditorBlock } from "../../../domain/pageContent";
import type { AttachmentRepository } from "../../../repositories/attachmentRepository";
import type { WhiteboardRepository } from "../../../repositories/whiteboardRepository";
import type { Attachment } from "../../../domain/attachment";
import type { Whiteboard } from "../../../domain/whiteboard";

function fakeAttachmentRepository(attachments: Attachment[] = []): AttachmentRepository {
  const byId = new Map(attachments.map((a) => [a.id, a]));
  return {
    createAttachment: () => {
      throw new Error("not implemented in fake");
    },
    getAttachmentById: async (id: string) => {
      const found = byId.get(id);
      if (!found) throw new Error(`attachment not found: ${id}`);
      return found;
    },
    listAttachmentsForPage: () => {
      throw new Error("not implemented in fake");
    },
  };
}

function fakeWhiteboardRepository(whiteboards: Whiteboard[] = []): WhiteboardRepository {
  const byId = new Map(whiteboards.map((w) => [w.id, w]));
  return {
    getWhiteboardById: async (id: string) => {
      const found = byId.get(id);
      if (!found) throw new Error(`whiteboard not found: ${id}`);
      return found;
    },
  } as unknown as WhiteboardRepository;
}

function makeAttachment(overrides: Partial<Attachment> & { id: string }): Attachment {
  return {
    pageId: "page-1",
    kind: "image",
    originalName: "photo.png",
    relativePath: "attachments/photo.png",
    mimeType: "image/png",
    sizeBytes: 100,
    sha256: "abc",
    width: 10,
    height: 10,
    pageCount: null,
    durationMs: null,
    audioCodec: null,
    sampleRateHz: null,
    channelCount: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    detachedAt: null,
    ...overrides,
  };
}

function makeWhiteboard(overrides: Partial<Whiteboard> & { id: string }): Whiteboard {
  return {
    title: "My Whiteboard",
    sceneJson: "{}",
    sceneHash: "hash",
    thumbnailDataUrl: null,
    isFavorite: false,
    isTemplate: false,
    templateCategory: null,
    templateDescription: null,
    trashedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Whiteboard;
}

function paragraph(text: string, styles: Record<string, boolean> = {}, id = "p1"): EditorBlock {
  return {
    id,
    type: "paragraph",
    props: {},
    content: [{ type: "text", text, styles }],
    children: [],
  } as unknown as EditorBlock;
}

function heading(level: number, text: string, id = "h1"): EditorBlock {
  return {
    id,
    type: "heading",
    props: { level },
    content: [{ type: "text", text, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

const emptyAttachments = fakeAttachmentRepository();
const emptyWhiteboards = fakeWhiteboardRepository();

describe("buildPdfDrawPlan", () => {
  it("produces a heading op and a paragraph op in document order", async () => {
    const ops = await buildPdfDrawPlan(
      [heading(1, "Title"), paragraph("Body text")],
      emptyAttachments,
      emptyWhiteboards,
    );
    expect(ops).toEqual([
      { type: "heading", level: 1, runs: [{ text: "Title", bold: false, italic: false, code: false }] },
      { type: "paragraph", runs: [{ text: "Body text", bold: false, italic: false, code: false }] },
    ]);
  });

  it("clamps heading levels above 3 down to 3", async () => {
    const ops = await buildPdfDrawPlan([heading(6, "Deep")], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([
      { type: "heading", level: 3, runs: [{ text: "Deep", bold: false, italic: false, code: false }] },
    ]);
  });

  it("carries bold/italic/code styles onto runs", async () => {
    const block = paragraph("styled", { bold: true, italic: true, code: true });
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([
      { type: "paragraph", runs: [{ text: "styled", bold: true, italic: true, code: true }] },
    ]);
  });

  it("attaches a link href onto its run", async () => {
    const block = {
      id: "p1",
      type: "paragraph",
      props: {},
      content: [
        {
          type: "link",
          href: "https://example.com",
          content: [{ type: "text", text: "click here", styles: {} }],
        },
      ],
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([
      {
        type: "paragraph",
        runs: [{ text: "click here", bold: false, italic: false, code: false, link: "https://example.com" }],
      },
    ]);
  });

  it("numbers consecutive numberedListItem blocks starting at 1, resetting when interrupted", async () => {
    const numbered = (text: string, id: string): EditorBlock =>
      ({
        id,
        type: "numberedListItem",
        props: {},
        content: [{ type: "text", text, styles: {} }],
        children: [],
      }) as unknown as EditorBlock;

    const ops = await buildPdfDrawPlan(
      [numbered("first", "n1"), numbered("second", "n2"), paragraph("interrupt"), numbered("restarted", "n3")],
      emptyAttachments,
      emptyWhiteboards,
    );
    expect(ops.filter((op) => op.type === "numbered")).toEqual([
      { type: "numbered", depth: 0, number: 1, runs: [{ text: "first", bold: false, italic: false, code: false }] },
      { type: "numbered", depth: 0, number: 2, runs: [{ text: "second", bold: false, italic: false, code: false }] },
      {
        type: "numbered",
        depth: 0,
        number: 1,
        runs: [{ text: "restarted", bold: false, italic: false, code: false }],
      },
    ]);
  });

  it("produces a checklist op with the checked state", async () => {
    const block = {
      id: "c1",
      type: "checkListItem",
      props: { checked: true },
      content: [{ type: "text", text: "done", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([
      {
        type: "checklist",
        depth: 0,
        checked: true,
        runs: [{ text: "done", bold: false, italic: false, code: false }],
      },
    ]);
  });

  it("produces a code op with lines split on newlines", async () => {
    const block = {
      id: "code1",
      type: "codeBlock",
      props: { language: "rust" },
      content: [{ type: "text", text: "fn main() {}\n// done", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([{ type: "code", lines: ["fn main() {}", "// done"] }]);
  });

  it("produces a table op with one run-array per cell", async () => {
    const block = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        rows: [
          { cells: [[{ type: "text", text: "Name", styles: {} }], [{ type: "text", text: "Value", styles: {} }]] },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([
      {
        type: "table",
        rows: [
          [
            [{ text: "Name", bold: false, italic: false, code: false }],
            [{ text: "Value", bold: false, italic: false, code: false }],
          ],
        ],
      },
    ]);
  });

  it("produces a divider op", async () => {
    const block = { id: "d1", type: "divider", props: {}, content: undefined, children: [] } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([{ type: "divider" }]);
  });

  it("falls back to an unavailable-image reference when the attachment can't be resolved", async () => {
    const block = {
      id: "img1",
      type: "image",
      props: { url: "nexanote-attachment://missing-id" },
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([block], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([{ type: "reference", label: "[Image unavailable]" }]);
  });

  it("references a PDF/genericFile/audioNote block by name and caption, never a UUID or path", async () => {
    const pdfBlock = {
      id: "pdf1",
      type: "pdf",
      props: { name: "report.pdf", caption: "Q1 report" },
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan([pdfBlock], emptyAttachments, emptyWhiteboards);
    expect(ops).toEqual([{ type: "reference", label: "[PDF: report.pdf — Q1 report]" }]);
  });

  it("references a whiteboard by title when no thumbnail is available", async () => {
    const whiteboard = makeWhiteboard({ id: "wb-1", title: "Brainstorm", thumbnailDataUrl: null });
    const block = {
      id: "wb-block",
      type: "whiteboardNote",
      props: { whiteboardId: "wb-1" },
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan(
      [block],
      emptyAttachments,
      fakeWhiteboardRepository([whiteboard]),
    );
    expect(ops).toEqual([{ type: "reference", label: "[Whiteboard: Brainstorm]" }]);
  });

  it("includes a real image op for a whiteboard's thumbnail when one exists", async () => {
    // A 1x1 transparent PNG, base64-encoded.
    const tinyPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const whiteboard = makeWhiteboard({
      id: "wb-2",
      title: "Diagram",
      thumbnailDataUrl: `data:image/png;base64,${tinyPngBase64}`,
    });
    const block = {
      id: "wb-block",
      type: "whiteboardNote",
      props: { whiteboardId: "wb-2" },
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan(
      [block],
      emptyAttachments,
      fakeWhiteboardRepository([whiteboard]),
    );
    expect(ops).toHaveLength(2);
    expect(ops[0]).toEqual({ type: "reference", label: "[Whiteboard: Diagram]" });
    expect(ops[1].type).toBe("image");
    expect((ops[1] as { type: "image"; bytes: number[] }).bytes.length).toBeGreaterThan(0);
  });

  it("walks nested children, isolating numbered-list counters per parent", async () => {
    const nestedNumbered = (text: string, id: string): EditorBlock =>
      ({
        id,
        type: "numberedListItem",
        props: {},
        content: [{ type: "text", text, styles: {} }],
        children: [],
      }) as unknown as EditorBlock;
    const parent = {
      id: "parent",
      type: "numberedListItem",
      props: {},
      content: [{ type: "text", text: "outer", styles: {} }],
      children: [nestedNumbered("inner one", "c1"), nestedNumbered("inner two", "c2")],
    } as unknown as EditorBlock;

    const ops = await buildPdfDrawPlan([parent], emptyAttachments, emptyWhiteboards);
    const numberedOps = ops
      .filter((op) => op.type === "numbered")
      .map((op) => ({ depth: (op as { depth: number }).depth, number: (op as { number: number }).number }));
    expect(numberedOps).toEqual([
      { depth: 0, number: 1 },
      { depth: 1, number: 1 },
      { depth: 1, number: 2 },
    ]);
  });

  it("never includes an attachment's UUID or file path in any run text", async () => {
    const attachment = makeAttachment({ id: "11111111-1111-4111-8111-111111111111" });
    const block = {
      id: "pdf1",
      type: "pdf",
      props: { name: "notes.pdf" },
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    const ops = await buildPdfDrawPlan(
      [block],
      fakeAttachmentRepository([attachment]),
      emptyWhiteboards,
    );
    const serialized = JSON.stringify(ops);
    expect(serialized).not.toContain(attachment.id);
    expect(serialized).not.toContain(attachment.relativePath);
  });
});
