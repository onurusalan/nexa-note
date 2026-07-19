import { describe, expect, it } from "vitest";
import {
  extractPlainText,
  isEmptyStoredDocument,
  parseStoredContent,
  serializeBlocks,
  toInitialBlocks,
} from "../pageContentCodec";
import type { EditorBlock } from "../../domain/pageContent";
import { InvalidContentError, UnsupportedSchemaVersionError } from "../../domain/errors";
import { PAGE_CONTENT_SCHEMA_VERSION } from "../../domain/page";

function text(value: string): unknown[] {
  return [{ type: "text", text: value, styles: {} }];
}

function paragraph(value: string, id = "p1"): EditorBlock {
  return {
    id,
    type: "paragraph",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function heading(value: string, level: 1 | 2 | 3, id = "h1"): EditorBlock {
  return {
    id,
    type: "heading",
    props: {
      level,
      textColor: "default",
      backgroundColor: "default",
      textAlignment: "left",
    },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function bulletListItem(value: string, id = "b1"): EditorBlock {
  return {
    id,
    type: "bulletListItem",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function numberedListItem(value: string, id = "n1"): EditorBlock {
  return {
    id,
    type: "numberedListItem",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function checkListItem(value: string, checked: boolean, id = "c1"): EditorBlock {
  return {
    id,
    type: "checkListItem",
    props: {
      checked,
      textColor: "default",
      backgroundColor: "default",
      textAlignment: "left",
    },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function quote(value: string, id = "q1"): EditorBlock {
  return {
    id,
    type: "quote",
    props: { textColor: "default", backgroundColor: "default" },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function codeBlock(value: string, language = "javascript", id = "cb1"): EditorBlock {
  return {
    id,
    type: "codeBlock",
    props: { language },
    content: text(value),
    children: [],
  } as unknown as EditorBlock;
}

function toggleListItem(value: string, id = "tg1", children: EditorBlock[] = []): EditorBlock {
  return {
    id,
    type: "toggleListItem",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: text(value),
    children,
  } as unknown as EditorBlock;
}

describe("pageContentCodec: serialization", () => {
  it("serializes an empty document as an empty JSON array", () => {
    expect(serializeBlocks([])).toBe("[]");
  });

  it("round-trips paragraph content through JSON", () => {
    const blocks = [paragraph("Hello world")];
    const json = serializeBlocks(blocks);
    const parsed = parseStoredContent("page-1", json, PAGE_CONTENT_SCHEMA_VERSION);
    expect(parsed).toEqual(blocks);
  });

  it("round-trips heading content", () => {
    const blocks = [heading("Title", 2)];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("round-trips bullet list content", () => {
    const blocks = [bulletListItem("Item one")];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("round-trips numbered list content", () => {
    const blocks = [numberedListItem("Item one")];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("round-trips checklist content, including checked state", () => {
    const blocks = [checkListItem("Buy milk", true)];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
    expect((parsed[0] as { props: { checked: boolean } }).props.checked).toBe(true);
  });

  it("round-trips quote content", () => {
    const blocks = [quote("A quote")];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("round-trips code block content", () => {
    const blocks = [codeBlock("const x = 1;", "typescript")];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("preserves inline formatting (styles) through a round trip", () => {
    const blocks = [
      {
        id: "p1",
        type: "paragraph",
        props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
        content: [{ type: "text", text: "bold text", styles: { bold: true } }],
        children: [],
      } as unknown as EditorBlock,
    ];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("round-trips toggle list content, including nested children", () => {
    const blocks = [toggleListItem("Parent toggle", "tg1", [paragraph("Nested", "p-nested")])];
    const parsed = parseStoredContent(
      "page-1",
      serializeBlocks(blocks),
      PAGE_CONTENT_SCHEMA_VERSION,
    );
    expect(parsed).toEqual(blocks);
  });

  it("retains the schema version separately from block content", () => {
    const blocks = [paragraph("hi")];
    const json = serializeBlocks(blocks);
    // schemaVersion is tracked in the page_contents row, not inside content_json.
    expect(json.includes("schemaVersion")).toBe(false);
    expect(() => parseStoredContent("page-1", json, PAGE_CONTENT_SCHEMA_VERSION)).not.toThrow();
  });

  it("rejects malformed JSON", () => {
    expect(() =>
      parseStoredContent("page-1", "{not valid json", PAGE_CONTENT_SCHEMA_VERSION),
    ).toThrow(InvalidContentError);
  });

  it("rejects JSON that isn't a block array", () => {
    expect(() =>
      parseStoredContent("page-1", JSON.stringify({ foo: "bar" }), PAGE_CONTENT_SCHEMA_VERSION),
    ).toThrow(InvalidContentError);
  });

  it("rejects an array of blocks missing required fields", () => {
    const malformed = JSON.stringify([{ id: "1" }]);
    expect(() => parseStoredContent("page-1", malformed, PAGE_CONTENT_SCHEMA_VERSION)).toThrow(
      InvalidContentError,
    );
  });

  it("rejects a schema version newer than this app supports", () => {
    expect(() =>
      parseStoredContent("page-1", "[]", PAGE_CONTENT_SCHEMA_VERSION + 1),
    ).toThrow(UnsupportedSchemaVersionError);
  });
});

describe("pageContentCodec: empty document handling", () => {
  it("treats an empty array as an empty document", () => {
    expect(isEmptyStoredDocument([])).toBe(true);
  });

  it("treats a non-empty array as non-empty", () => {
    expect(isEmptyStoredDocument([paragraph("hi")])).toBe(false);
  });

  it("converts an empty document to undefined initial content", () => {
    expect(toInitialBlocks([])).toBeUndefined();
  });

  it("passes non-empty documents through unchanged", () => {
    const blocks = [paragraph("hi")];
    expect(toInitialBlocks(blocks)).toBe(blocks);
  });
});

describe("pageContentCodec: plain text extraction", () => {
  it("extracts paragraph text", () => {
    expect(extractPlainText([paragraph("Hello world")])).toBe("Hello world");
  });

  it("separates multiple blocks with newlines", () => {
    expect(extractPlainText([paragraph("First"), paragraph("Second")])).toBe("First\nSecond");
  });

  it("extracts heading text", () => {
    expect(extractPlainText([heading("A title", 1)])).toBe("A title");
  });

  it("extracts bullet list text", () => {
    expect(extractPlainText([bulletListItem("Milk"), bulletListItem("Eggs")])).toBe(
      "Milk\nEggs",
    );
  });

  it("extracts numbered list text", () => {
    expect(extractPlainText([numberedListItem("Step one")])).toBe("Step one");
  });

  it("extracts checklist text regardless of checked state", () => {
    expect(
      extractPlainText([checkListItem("Done thing", true), checkListItem("Todo thing", false)]),
    ).toBe("Done thing\nTodo thing");
  });

  it("extracts quote text", () => {
    expect(extractPlainText([quote("To be or not to be")])).toBe("To be or not to be");
  });

  it("extracts code block text", () => {
    expect(extractPlainText([codeBlock("const x = 1;")])).toBe("const x = 1;");
  });

  it("joins inline formatted runs without style metadata", () => {
    const blocks = [
      {
        id: "p1",
        type: "paragraph",
        props: {},
        content: [
          { type: "text", text: "bold ", styles: { bold: true } },
          { type: "text", text: "and italic", styles: { italic: true } },
        ],
        children: [],
      } as unknown as EditorBlock,
    ];
    expect(extractPlainText(blocks)).toBe("bold and italic");
  });

  it("extracts text nested inside link inline content", () => {
    const blocks = [
      {
        id: "p1",
        type: "paragraph",
        props: {},
        content: [
          { type: "text", text: "see ", styles: {} },
          {
            type: "link",
            href: "https://example.com",
            content: [{ type: "text", text: "this link", styles: {} }],
          },
        ],
        children: [],
      } as unknown as EditorBlock,
    ];
    expect(extractPlainText(blocks)).toBe("see this link");
  });

  it("returns an empty string for an empty document", () => {
    expect(extractPlainText([])).toBe("");
  });

  it("includes nested children after their parent block's text", () => {
    const child = paragraph("Nested child", "child1");
    const parent = { ...paragraph("Parent text", "parent1"), children: [child] } as EditorBlock;
    expect(extractPlainText([parent])).toBe("Parent text\nNested child");
  });

  it("does not throw on a block with unsupported/malformed content shape", () => {
    const strange = {
      id: "x1",
      type: "divider",
      props: {},
      content: undefined,
      children: [],
    } as unknown as EditorBlock;
    expect(() => extractPlainText([strange])).not.toThrow();
    expect(extractPlainText([strange])).toBe("");
  });

  it("never includes raw JSON or block metadata in the output", () => {
    const result = extractPlainText([checkListItem("Buy milk", true)]);
    expect(result).not.toContain("checked");
    expect(result).not.toContain("{");
    expect(result).not.toContain("props");
  });

  it("extracts toggle text, including nested content in reading order", () => {
    const result = extractPlainText([
      toggleListItem("Parent toggle", "tg1", [
        paragraph("First nested line", "n1"),
        paragraph("Second nested line", "n2"),
      ]),
    ]);
    expect(result).toBe("Parent toggle\nFirst nested line\nSecond nested line");
  });

  it("extracts table text row by row, cells joined with ' | '", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined, undefined],
        rows: [
          { cells: [text("Name"), text("Age")] },
          { cells: [text("Ada"), text("36")] },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    expect(extractPlainText([tableBlock])).toBe("Name | Age\nAda | 36");
  });

  it("skips a table row where every cell is empty, without throwing", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined],
        rows: [{ cells: [text("")] }],
      },
      children: [],
    } as unknown as EditorBlock;
    expect(() => extractPlainText([tableBlock])).not.toThrow();
    expect(extractPlainText([tableBlock])).toBe("");
  });

  it("does not throw on a malformed table content shape", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: { type: "tableContent" }, // missing `rows`
      children: [],
    } as unknown as EditorBlock;
    expect(() => extractPlainText([tableBlock])).not.toThrow();
    expect(extractPlainText([tableBlock])).toBe("");
  });
});

describe("pageContentCodec: link safety", () => {
  function paragraphWithLink(href: string, text = "click here"): EditorBlock {
    return {
      id: "p1",
      type: "paragraph",
      props: {},
      content: [{ type: "link", href, content: [{ type: "text", text, styles: {} }] }],
      children: [],
    } as unknown as EditorBlock;
  }

  it("allows http links", () => {
    const json = serializeBlocks([paragraphWithLink("http://example.com")]);
    expect(JSON.parse(json)[0].content[0].type).toBe("link");
    expect(JSON.parse(json)[0].content[0].href).toBe("http://example.com");
  });

  it("allows https links", () => {
    const json = serializeBlocks([paragraphWithLink("https://example.com/page")]);
    expect(JSON.parse(json)[0].content[0].href).toBe("https://example.com/page");
  });

  it("allows mailto links", () => {
    const json = serializeBlocks([paragraphWithLink("mailto:someone@example.com")]);
    expect(JSON.parse(json)[0].content[0].href).toBe("mailto:someone@example.com");
  });

  it("strips a javascript: link but keeps the visible text", () => {
    const json = serializeBlocks([paragraphWithLink("javascript:alert(1)", "click here")]);
    const content = JSON.parse(json)[0].content;
    expect(content.some((n: { type: string }) => n.type === "link")).toBe(false);
    expect(content.map((n: { text?: string }) => n.text).join("")).toBe("click here");
  });

  it("strips a data: link but keeps the visible text", () => {
    const json = serializeBlocks([
      paragraphWithLink("data:text/html,<script>alert(1)</script>", "safe label"),
    ]);
    const content = JSON.parse(json)[0].content;
    expect(content.some((n: { type: string }) => n.type === "link")).toBe(false);
    expect(content.map((n: { text?: string }) => n.text).join("")).toBe("safe label");
  });

  it("strips links using an unrecognized scheme (allow-list, not a deny-list)", () => {
    const json = serializeBlocks([paragraphWithLink("file:///etc/passwd", "text")]);
    const content = JSON.parse(json)[0].content;
    expect(content.some((n: { type: string }) => n.type === "link")).toBe(false);
  });

  it("sanitizes links nested inside block children", () => {
    const parent = {
      id: "parent",
      type: "toggleListItem",
      props: {},
      content: [],
      children: [paragraphWithLink("javascript:alert(1)", "bad")],
    } as unknown as EditorBlock;
    const json = serializeBlocks([parent]);
    const child = JSON.parse(json)[0].children[0];
    expect(child.content.some((n: { type: string }) => n.type === "link")).toBe(false);
  });

  it("sanitizes an unsafe link nested inside a table cell (raw inline-array cell shape)", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined],
        rows: [
          {
            cells: [
              [{ type: "link", href: "javascript:alert(1)", content: [{ type: "text", text: "bad", styles: {} }] }],
            ],
          },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    const json = serializeBlocks([tableBlock]);
    const cell = JSON.parse(json)[0].content.rows[0].cells[0];
    expect(cell.some((n: { type: string }) => n.type === "link")).toBe(false);
    expect(cell.map((n: { text?: string }) => n.text).join("")).toBe("bad");
  });

  it("sanitizes an unsafe link nested inside a table cell (wrapped tableCell shape)", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined],
        rows: [
          {
            cells: [
              {
                type: "tableCell",
                props: {},
                content: [
                  { type: "link", href: "javascript:alert(1)", content: [{ type: "text", text: "bad", styles: {} }] },
                ],
              },
            ],
          },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    const json = serializeBlocks([tableBlock]);
    const cell = JSON.parse(json)[0].content.rows[0].cells[0];
    expect(cell.content.some((n: { type: string }) => n.type === "link")).toBe(false);
  });

  it("leaves a safe https link inside a table cell intact", () => {
    const tableBlock = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        columnWidths: [undefined],
        rows: [
          {
            cells: [
              [{ type: "link", href: "https://example.com", content: [{ type: "text", text: "ok", styles: {} }] }],
            ],
          },
        ],
      },
      children: [],
    } as unknown as EditorBlock;
    const json = serializeBlocks([tableBlock]);
    const cell = JSON.parse(json)[0].content.rows[0].cells[0];
    expect(cell[0].type).toBe("link");
    expect(cell[0].href).toBe("https://example.com");
  });
});

const VALID_ATTACHMENT_UUID = "a3f1c2d4-5678-4abc-9def-0123456789ab";
const VALID_ATTACHMENT_URI = `nexanote://attachment/${VALID_ATTACHMENT_UUID}`;

function imageBlock(
  overrides: { url?: string; caption?: string; previewWidth?: number; textAlignment?: string } = {},
  id = "img1",
): EditorBlock {
  return {
    id,
    type: "image",
    props: {
      url: overrides.url ?? VALID_ATTACHMENT_URI,
      name: "photo.png",
      caption: overrides.caption ?? "",
      previewWidth: overrides.previewWidth ?? 640,
      textAlignment: overrides.textAlignment ?? "left",
    },
    content: undefined,
    children: [],
  } as unknown as EditorBlock;
}

describe("pageContentCodec: image block serialization", () => {
  it("serializes and round-trips an image block", () => {
    const blocks = [imageBlock()];
    const parsed = parseStoredContent("page-1", serializeBlocks(blocks), PAGE_CONTENT_SCHEMA_VERSION);
    expect((parsed[0] as unknown as { props: { url: string } }).props.url).toBe(
      VALID_ATTACHMENT_URI,
    );
  });

  it("preserves the attachment URI through a round trip", () => {
    const blocks = [imageBlock()];
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.url).toBe(VALID_ATTACHMENT_URI);
  });

  it("preserves caption through a round trip", () => {
    const blocks = [imageBlock({ caption: "A scenic view" })];
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.caption).toBe("A scenic view");
  });

  it("preserves previewWidth through a round trip", () => {
    const blocks = [imageBlock({ previewWidth: 960 })];
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.previewWidth).toBe(960);
  });

  it("preserves alignment through a round trip", () => {
    const blocks = [imageBlock({ textAlignment: "center" })];
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.textAlignment).toBe("center");
  });

  it("never serializes a resolved runtime asset URL", () => {
    const json = serializeBlocks([imageBlock()]);
    expect(json).not.toContain("asset:");
    expect(json).not.toContain("asset.localhost");
  });

  it("rejects a remote https image URL, resetting it to empty", () => {
    const json = serializeBlocks([imageBlock({ url: "https://example.com/image.png" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a remote http image URL", () => {
    const json = serializeBlocks([imageBlock({ url: "http://example.com/image.png" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a data URL", () => {
    const json = serializeBlocks([imageBlock({ url: "data:image/png;base64,aaaa" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a file URL", () => {
    const json = serializeBlocks([imageBlock({ url: "file:///Users/someone/photo.png" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a malformed nexanote:// URI (invalid uuid)", () => {
    const json = serializeBlocks([imageBlock({ url: "nexanote://attachment/not-a-uuid" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("allows an empty url (idle/unset image block)", () => {
    const json = serializeBlocks([imageBlock({ url: "" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("includes the caption in plain text", () => {
    expect(extractPlainText([imageBlock({ caption: "A scenic view" })])).toBe("A scenic view");
  });

  it("contributes no plain text when there is no caption", () => {
    expect(extractPlainText([imageBlock({ caption: "" })])).toBe("");
  });

  it("never includes the attachment id, path, hash, or asset URL in plain text", () => {
    const result = extractPlainText([imageBlock({ caption: "My photo" })]);
    expect(result).not.toContain(VALID_ATTACHMENT_UUID);
    expect(result).not.toContain("attachments/images");
    expect(result).not.toContain("asset:");
  });

  it("existing text-only documents remain valid after adding image support", () => {
    const blocks = [paragraph("just text, no images")];
    const parsed = parseStoredContent("page-1", serializeBlocks(blocks), PAGE_CONTENT_SCHEMA_VERSION);
    expect(parsed).toEqual(blocks);
  });
});

function pdfBlock(
  overrides: { url?: string; caption?: string; displayMode?: string; initialFitMode?: string; name?: string } = {},
  id = "pdf1",
): EditorBlock {
  return {
    id,
    type: "pdf",
    props: {
      url: overrides.url ?? VALID_ATTACHMENT_URI,
      name: overrides.name ?? "report.pdf",
      caption: overrides.caption ?? "",
      displayMode: overrides.displayMode ?? "card",
      initialFitMode: overrides.initialFitMode ?? "width",
    },
    content: undefined,
    children: [],
  } as unknown as EditorBlock;
}

function genericFileBlock(
  overrides: { url?: string; caption?: string; name?: string } = {},
  id = "file1",
): EditorBlock {
  return {
    id,
    type: "genericFile",
    props: {
      url: overrides.url ?? VALID_ATTACHMENT_URI,
      name: overrides.name ?? "notes.txt",
      caption: overrides.caption ?? "",
    },
    content: undefined,
    children: [],
  } as unknown as EditorBlock;
}

describe("pageContentCodec: pdf block serialization", () => {
  it("serializes and round-trips a pdf block", () => {
    const json = serializeBlocks([pdfBlock()]);
    expect(JSON.parse(json)[0].props.url).toBe(VALID_ATTACHMENT_URI);
  });

  it("preserves caption and displayMode through a round trip", () => {
    const json = serializeBlocks([pdfBlock({ caption: "Q3 report", displayMode: "embedded" })]);
    const props = JSON.parse(json)[0].props;
    expect(props.caption).toBe("Q3 report");
    expect(props.displayMode).toBe("embedded");
  });

  it("never serializes a resolved runtime asset URL", () => {
    const json = serializeBlocks([pdfBlock()]);
    expect(json).not.toContain("asset:");
    expect(json).not.toContain("asset.localhost");
  });

  it("rejects a remote https PDF URL, resetting it to empty", () => {
    const json = serializeBlocks([pdfBlock({ url: "https://example.com/doc.pdf" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a blob URL", () => {
    const json = serializeBlocks([pdfBlock({ url: "blob:http://localhost/abc-123" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a malformed nexanote:// URI", () => {
    const json = serializeBlocks([pdfBlock({ url: "nexanote://attachment/not-a-uuid" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("falls back an invalid stored displayMode to 'card'", () => {
    const blocks = [pdfBlock()];
    (blocks[0] as unknown as { props: { displayMode: string } }).props.displayMode = "not-a-real-mode";
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.displayMode).toBe("card");
  });

  it("falls back an invalid stored initialFitMode to 'width'", () => {
    const blocks = [pdfBlock()];
    (blocks[0] as unknown as { props: { initialFitMode: string } }).props.initialFitMode = "zoomed";
    const json = serializeBlocks(blocks);
    expect(JSON.parse(json)[0].props.initialFitMode).toBe("width");
  });

  it("does not persist a current page, zoom, rotation, or search query (no such props exist on the schema)", () => {
    const json = serializeBlocks([pdfBlock()]);
    const props = JSON.parse(json)[0].props;
    expect(props).not.toHaveProperty("currentPage");
    expect(props).not.toHaveProperty("zoom");
    expect(props).not.toHaveProperty("rotation");
    expect(props).not.toHaveProperty("searchQuery");
  });

  it("includes '[PDF: name — caption]' in plain text", () => {
    expect(extractPlainText([pdfBlock({ name: "report.pdf", caption: "Q3 numbers" })])).toBe(
      "[PDF: report.pdf — Q3 numbers]",
    );
  });

  it("includes only the name when there is no caption", () => {
    expect(extractPlainText([pdfBlock({ name: "report.pdf", caption: "" })])).toBe("[PDF: report.pdf]");
  });

  it("never includes the attachment id, path, or asset URL in plain text", () => {
    const result = extractPlainText([pdfBlock({ caption: "Annual report" })]);
    expect(result).not.toContain(VALID_ATTACHMENT_UUID);
    expect(result).not.toContain("attachments/pdf");
    expect(result).not.toContain("asset:");
  });
});

describe("pageContentCodec: text alignment", () => {
  function paragraphWithAlignment(textAlignment: unknown): unknown {
    return {
      id: "p1",
      type: "paragraph",
      props: { textAlignment },
      content: [{ type: "text", text: "hi", styles: {} }],
      children: [],
    };
  }

  it.each(["left", "center", "right", "justify"])(
    "preserves a valid alignment (%s) through a round trip",
    (alignment) => {
      const json = serializeBlocks([paragraphWithAlignment(alignment) as never]);
      expect(JSON.parse(json)[0].props.textAlignment).toBe(alignment);
    },
  );

  it("falls back an invalid stored alignment to 'left'", () => {
    const json = serializeBlocks([paragraphWithAlignment("diagonal") as never]);
    expect(JSON.parse(json)[0].props.textAlignment).toBe("left");
  });

  it("falls back a non-string stored alignment to 'left'", () => {
    const json = serializeBlocks([paragraphWithAlignment(42) as never]);
    expect(JSON.parse(json)[0].props.textAlignment).toBe("left");
  });

  it("applies the same fallback to headings", () => {
    const heading = {
      id: "h1",
      type: "heading",
      props: { level: 1, textAlignment: "not-real" },
      content: [{ type: "text", text: "Title", styles: {} }],
      children: [],
    };
    const json = serializeBlocks([heading as never]);
    const props = JSON.parse(json)[0].props;
    expect(props.textAlignment).toBe("left");
    // Unrelated props are untouched by the fallback.
    expect(props.level).toBe(1);
  });

  it("applies the same fallback to individual table cells", () => {
    const table = {
      id: "t1",
      type: "table",
      props: {},
      content: {
        type: "tableContent",
        rows: [
          {
            cells: [
              {
                type: "tableCell",
                content: [{ type: "text", text: "A", styles: {} }],
                props: { textAlignment: "bogus" },
              },
            ],
          },
        ],
      },
      children: [],
    };
    const json = serializeBlocks([table as never]);
    const cellProps = JSON.parse(json)[0].content.rows[0].cells[0].props;
    expect(cellProps.textAlignment).toBe("left");
  });

  it("does not add a textAlignment prop to a block that never had one", () => {
    const code = {
      id: "c1",
      type: "codeBlock",
      props: { language: "ts" },
      content: [{ type: "text", text: "const x = 1;", styles: {} }],
      children: [],
    };
    const json = serializeBlocks([code as never]);
    const props = JSON.parse(json)[0].props;
    expect(props).not.toHaveProperty("textAlignment");
  });

  it("sanitizes alignment on nested children too", () => {
    const parent = {
      id: "p1",
      type: "paragraph",
      props: {},
      content: [{ type: "text", text: "parent", styles: {} }],
      children: [paragraphWithAlignment("invalid")],
    };
    const json = serializeBlocks([parent as never]);
    expect(JSON.parse(json)[0].children[0].props.textAlignment).toBe("left");
  });
});

describe("pageContentCodec: generic file block serialization", () => {
  it("serializes and round-trips a generic file block", () => {
    const json = serializeBlocks([genericFileBlock()]);
    expect(JSON.parse(json)[0].props.url).toBe(VALID_ATTACHMENT_URI);
  });

  it("rejects a remote https file URL, resetting it to empty", () => {
    const json = serializeBlocks([genericFileBlock({ url: "https://example.com/notes.txt" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("rejects a data URL", () => {
    const json = serializeBlocks([genericFileBlock({ url: "data:text/plain;base64,aGVsbG8=" })]);
    expect(JSON.parse(json)[0].props.url).toBe("");
  });

  it("includes '[File: name — caption]' in plain text", () => {
    expect(extractPlainText([genericFileBlock({ name: "notes.txt", caption: "Meeting notes" })])).toBe(
      "[File: notes.txt — Meeting notes]",
    );
  });

  it("contributes no plain text when there is no name or caption", () => {
    expect(extractPlainText([genericFileBlock({ name: "", caption: "" })])).toBe("");
  });

  it("existing text-only documents remain valid after adding file support", () => {
    const blocks = [paragraph("just text, no files")];
    const parsed = parseStoredContent("page-1", serializeBlocks(blocks), PAGE_CONTENT_SCHEMA_VERSION);
    expect(parsed).toEqual(blocks);
  });
});
