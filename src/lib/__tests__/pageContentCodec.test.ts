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
});
