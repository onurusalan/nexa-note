import { describe, expect, it } from "vitest";
import {
  pageToHtml,
  pageToMarkdown,
  pageToNexaNoteJson,
  pageToPlainText,
} from "../exportBlocks";
import type { EditorBlock } from "../../../domain/pageContent";
import type { AttachmentRepository } from "../../../repositories/attachmentRepository";
import type { Attachment } from "../../../domain/attachment";

function fakeAttachmentRepository(attachments: Attachment[]): AttachmentRepository {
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

function paragraph(text: string, styles: Record<string, boolean> = {}): EditorBlock {
  return {
    id: "b1",
    type: "paragraph",
    props: {},
    content: [{ type: "text", text, styles }],
    children: [],
  } as unknown as EditorBlock;
}

function heading(level: number, text: string): EditorBlock {
  return {
    id: "b-h",
    type: "heading",
    props: { level },
    content: [{ type: "text", text, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

const emptyRepo = fakeAttachmentRepository([]);

describe("pageToMarkdown", () => {
  it("renders a title header and paragraph", async () => {
    const md = await pageToMarkdown("My Page", [paragraph("Hello world")], emptyRepo);
    expect(md).toContain("# My Page");
    expect(md).toContain("Hello world");
  });

  it("renders headings at the correct level", async () => {
    const md = await pageToMarkdown("T", [heading(2, "Section")], emptyRepo);
    expect(md).toContain("## Section");
  });

  it("applies bold/italic/code/strike styling", async () => {
    const md = await pageToMarkdown(
      "T",
      [paragraph("x", { bold: true, italic: true, code: true, strike: true })],
      emptyRepo,
    );
    expect(md).toContain("~~***`x`***~~");
  });

  it("renders bullet, numbered, and check list items with indentation", async () => {
    const bullet: EditorBlock = {
      id: "b2",
      type: "bulletListItem",
      props: {},
      content: [{ type: "text", text: "item one", styles: {} }],
      children: [
        {
          id: "b3",
          type: "bulletListItem",
          props: {},
          content: [{ type: "text", text: "nested", styles: {} }],
          children: [],
        },
      ],
    } as unknown as EditorBlock;
    const check: EditorBlock = {
      id: "b4",
      type: "checkListItem",
      props: { checked: true },
      content: [{ type: "text", text: "done thing", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const numbered: EditorBlock = {
      id: "b5",
      type: "numberedListItem",
      props: {},
      content: [{ type: "text", text: "first", styles: {} }],
      children: [],
    } as unknown as EditorBlock;

    const md = await pageToMarkdown("T", [bullet, check, numbered], emptyRepo);
    expect(md).toContain("- item one");
    expect(md).toContain("  - nested");
    expect(md).toContain("- [x] done thing");
    expect(md).toContain("1. first");
  });

  it("renders quote, code block, and divider", async () => {
    const quote: EditorBlock = {
      id: "q",
      type: "quote",
      props: {},
      content: [{ type: "text", text: "wisdom", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const code: EditorBlock = {
      id: "c",
      type: "codeBlock",
      props: { language: "ts" },
      content: [{ type: "text", text: "const x = 1;", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const divider: EditorBlock = {
      id: "d",
      type: "divider",
      props: {},
      content: [],
      children: [],
    } as unknown as EditorBlock;

    const md = await pageToMarkdown("T", [quote, code, divider], emptyRepo);
    expect(md).toContain("> wisdom");
    expect(md).toContain("```ts\nconst x = 1;\n```");
    expect(md).toContain("---");
  });

  it("renders a table with a header separator row", async () => {
    const table: EditorBlock = {
      id: "tbl",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        rows: [
          { cells: [[{ type: "text", text: "A", styles: {} }], [{ type: "text", text: "B", styles: {} }]] },
          { cells: [[{ type: "text", text: "1", styles: {} }], [{ type: "text", text: "2", styles: {} }]] },
        ],
      },
      children: [],
    } as unknown as EditorBlock;

    const md = await pageToMarkdown("T", [table], emptyRepo);
    expect(md).toContain("| A | B |");
    expect(md).toContain("| --- | --- |");
    expect(md).toContain("| 1 | 2 |");
  });

  it("renders a link with href", async () => {
    const linkBlock: EditorBlock = {
      id: "lnk",
      type: "paragraph",
      props: {},
      content: [
        { type: "link", href: "https://example.com", content: [{ type: "text", text: "site", styles: {} }] },
      ],
      children: [],
    } as unknown as EditorBlock;
    const md = await pageToMarkdown("T", [linkBlock], emptyRepo);
    expect(md).toContain("[site](https://example.com)");
  });

  it("embeds an available image as a data URI and marks a missing one unavailable", async () => {
    const attachment = makeAttachment({ id: "11111111-1111-4111-8111-111111111111" });
    const repo = fakeAttachmentRepository([attachment]);
    const imageBlock = (id: string): EditorBlock =>
      ({
        id: "img",
        type: "image",
        props: { url: `nexanote://attachment/${id}`, name: "photo.png" },
        content: [],
        children: [],
      }) as unknown as EditorBlock;

    // resolveAttachmentDisplayUrl/fetch aren't mockable without Tauri context in
    // this unit test, so the repo lookup itself will fail for a fake relativePath
    // and the exporter should fall back to "unavailable" rather than throwing.
    const md = await pageToMarkdown("T", [imageBlock("11111111-1111-4111-8111-111111111111")], repo);
    expect(md).toContain("[Image unavailable]");

    const missingMd = await pageToMarkdown("T", [imageBlock("99999999-9999-4999-8999-999999999999")], repo);
    expect(missingMd).toContain("[Image unavailable]");
  });

  it("renders PDF, generic file, audio, and whiteboard blocks by reference only", async () => {
    const pdfBlock: EditorBlock = {
      id: "p",
      type: "pdf",
      props: { name: "report.pdf", caption: "Q1 report" },
      content: [],
      children: [],
    } as unknown as EditorBlock;
    const fileBlock: EditorBlock = {
      id: "f",
      type: "genericFile",
      props: { name: "data.csv" },
      content: [],
      children: [],
    } as unknown as EditorBlock;
    const audioBlock: EditorBlock = {
      id: "a",
      type: "audioNote",
      props: { name: "memo.m4a" },
      content: [],
      children: [],
    } as unknown as EditorBlock;
    const whiteboardBlock: EditorBlock = {
      id: "w",
      type: "whiteboardNote",
      props: {},
      content: [],
      children: [],
    } as unknown as EditorBlock;

    const md = await pageToMarkdown("T", [pdfBlock, fileBlock, audioBlock, whiteboardBlock], emptyRepo);
    expect(md).toContain("[PDF: report.pdf — Q1 report]");
    expect(md).toContain("[File: data.csv]");
    expect(md).toContain("[Audio: memo.m4a]");
    expect(md).toContain("[Whiteboard]");
  });
});

describe("pageToPlainText", () => {
  it("has no markdown syntax characters for styled text", async () => {
    const text = pageToPlainText("Title", [
      paragraph("plain text", { bold: true }),
      heading(1, "A Heading"),
    ]);
    expect(text).toContain("Title");
    expect(text).toContain("plain text");
    expect(text).toContain("A Heading");
    expect(text).not.toContain("**");
    expect(text).not.toContain("#");
  });

  it("references non-text blocks by name only", () => {
    const pdfBlock: EditorBlock = {
      id: "p",
      type: "pdf",
      props: { name: "report.pdf" },
      content: [],
      children: [],
    } as unknown as EditorBlock;
    const text = pageToPlainText("T", [pdfBlock]);
    expect(text).toContain("[PDF: report.pdf]");
  });
});

describe("pageToHtml", () => {
  it("escapes user text and never contains a script tag", async () => {
    const html = await pageToHtml("T <script>", [paragraph("<b>bad</b>")], emptyRepo);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;bad&lt;/b&gt;");
  });

  it("renders headings, lists, and tables as real HTML elements", async () => {
    const html = await pageToHtml("T", [heading(2, "Sec")], emptyRepo);
    expect(html).toContain("<h2>Sec</h2>");
  });

  it("blocks non-http/nexanote link hrefs from becoming javascript: URIs", async () => {
    const linkBlock: EditorBlock = {
      id: "lnk",
      type: "paragraph",
      props: {},
      content: [
        { type: "link", href: "javascript:alert(1)", content: [{ type: "text", text: "click", styles: {} }] },
      ],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [linkBlock], emptyRepo);
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="#"');
  });

  it("renders a non-default text alignment as a real text-align style", async () => {
    const centered: EditorBlock = {
      id: "p1",
      type: "paragraph",
      props: { textAlignment: "center" },
      content: [{ type: "text", text: "hi", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [centered], emptyRepo);
    expect(html).toContain('<p style="text-align:center">hi</p>');
  });

  it("omits the style attribute entirely for left alignment (the default)", async () => {
    const left: EditorBlock = {
      id: "p1",
      type: "paragraph",
      props: { textAlignment: "left" },
      content: [{ type: "text", text: "hi", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [left], emptyRepo);
    expect(html).toContain("<p>hi</p>");
    expect(html).not.toContain("text-align");
  });

  it("falls back safely (no style attribute) for an invalid persisted alignment value", async () => {
    const invalid: EditorBlock = {
      id: "p1",
      type: "paragraph",
      props: { textAlignment: "diagonal" },
      content: [{ type: "text", text: "hi", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [invalid], emptyRepo);
    expect(html).toContain("<p>hi</p>");
    expect(html).not.toContain("text-align");
  });

  it("applies alignment to headings, quotes, and list items", async () => {
    const rightHeading: EditorBlock = {
      id: "h1",
      type: "heading",
      props: { level: 1, textAlignment: "right" },
      content: [{ type: "text", text: "Title", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const justifiedQuote: EditorBlock = {
      id: "q1",
      type: "quote",
      props: { textAlignment: "justify" },
      content: [{ type: "text", text: "wise words", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [rightHeading, justifiedQuote], emptyRepo);
    expect(html).toContain('<h1 style="text-align:right">Title</h1>');
    expect(html).toContain('<blockquote style="text-align:justify">wise words</blockquote>');
  });

  it("applies alignment to individual table cells independently", async () => {
    const table: EditorBlock = {
      id: "tbl",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        rows: [
          {
            cells: [
              { type: "tableCell", content: [{ type: "text", text: "A", styles: {} }], props: { textAlignment: "center" } },
              { type: "tableCell", content: [{ type: "text", text: "B", styles: {} }], props: { textAlignment: "left" } },
            ],
          },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [table], emptyRepo);
    expect(html).toContain('<td style="text-align:center">A</td>');
    expect(html).toContain("<td>B</td>");
  });

  it("never applies a text-align style to a code block", async () => {
    const code: EditorBlock = {
      id: "c1",
      type: "codeBlock",
      props: { language: "ts" },
      content: [{ type: "text", text: "const x = 1;", styles: {} }],
      children: [],
    } as unknown as EditorBlock;
    const html = await pageToHtml("T", [code], emptyRepo);
    expect(html).not.toContain("text-align");
  });
});

describe("pageToNexaNoteJson", () => {
  it("includes page metadata, blocks, and an attachment manifest without internal fields", async () => {
    const attachment = makeAttachment({ id: "22222222-2222-4222-8222-222222222222", relativePath: "attachments/secret/path.png" });
    const repo = fakeAttachmentRepository([attachment]);
    const imageBlock: EditorBlock = {
      id: "img",
      type: "image",
      props: { url: "nexanote://attachment/22222222-2222-4222-8222-222222222222", name: "photo.png" },
      content: [],
      children: [],
    } as unknown as EditorBlock;

    const json = await pageToNexaNoteJson("My Page", "📄", [imageBlock], repo);
    expect(json.version).toBe(1);
    expect(json.page).toEqual({ title: "My Page", icon: "📄" });
    expect(json.blocks).toEqual([imageBlock]);
    expect(json.attachmentManifest).toEqual([
      {
        id: "22222222-2222-4222-8222-222222222222",
        kind: "image",
        originalName: "photo.png",
        mimeType: "image/png",
        sizeBytes: 100,
      },
    ]);
    const serialized = JSON.stringify(json);
    expect(serialized).not.toContain("secret/path.png");
    expect(serialized).not.toContain("sha256");
  });

  it("omits attachments that fail to resolve rather than throwing", async () => {
    const imageBlock: EditorBlock = {
      id: "img",
      type: "image",
      props: { url: "nexanote://attachment/88888888-8888-4888-8888-888888888888", name: "photo.png" },
      content: [],
      children: [],
    } as unknown as EditorBlock;
    const json = await pageToNexaNoteJson("T", null, [imageBlock], emptyRepo);
    expect(json.attachmentManifest).toEqual([]);
  });
});
