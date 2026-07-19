import { describe, expect, it } from "vitest";
import { extractHeadings } from "../tableOfContents";
import type { EditorBlock } from "../../../domain/pageContent";

function heading(id: string, level: 1 | 2 | 3, text: string, children: unknown[] = []): unknown {
  return {
    id,
    type: "heading",
    props: { level },
    content: text.length > 0 ? [{ type: "text", text, styles: {} }] : [],
    children,
  };
}

function paragraph(id: string, text: string): unknown {
  return {
    id,
    type: "paragraph",
    props: {},
    content: text.length > 0 ? [{ type: "text", text, styles: {} }] : [],
    children: [],
  };
}

function blocks(...items: unknown[]): EditorBlock[] {
  return items as unknown as EditorBlock[];
}

describe("extractHeadings", () => {
  it("returns an empty list for a document with no headings", () => {
    expect(extractHeadings(blocks(paragraph("p1", "hello")))).toEqual([]);
  });

  it("extracts H1-H3 headings in document order with their text and level", () => {
    const result = extractHeadings(
      blocks(
        heading("h1", 1, "Introduction"),
        paragraph("p1", "some body text"),
        heading("h2", 2, "Background"),
        heading("h3", 3, "Details"),
      ),
    );
    expect(result).toEqual([
      { id: "h1", level: 1, text: "Introduction" },
      { id: "h2", level: 2, text: "Background" },
      { id: "h3", level: 3, text: "Details" },
    ]);
  });

  it("skips a heading level outside 1-3", () => {
    const result = extractHeadings(
      blocks({ id: "h9", type: "heading", props: { level: 9 }, content: [{ type: "text", text: "Odd", styles: {} }], children: [] }),
    );
    expect(result).toEqual([]);
  });

  it("skips an empty heading (no text content)", () => {
    const result = extractHeadings(blocks(heading("h1", 1, "")));
    expect(result).toEqual([]);
  });

  it("skips a whitespace-only heading", () => {
    const result = extractHeadings(blocks(heading("h1", 1, "   ")));
    expect(result).toEqual([]);
  });

  it("keeps duplicate heading text as separate entries with distinct ids", () => {
    const result = extractHeadings(blocks(heading("h1", 1, "Notes"), heading("h2", 1, "Notes")));
    expect(result).toEqual([
      { id: "h1", level: 1, text: "Notes" },
      { id: "h2", level: 1, text: "Notes" },
    ]);
  });

  it("descends into nested children to find headings inside them", () => {
    const nested = heading("h1", 1, "Top", [heading("h2", 2, "Nested")]);
    const result = extractHeadings(blocks(nested));
    expect(result).toEqual([
      { id: "h1", level: 1, text: "Top" },
      { id: "h2", level: 2, text: "Nested" },
    ]);
  });

  it("trims surrounding whitespace from heading text", () => {
    const result = extractHeadings(blocks(heading("h1", 1, "  Padded  ")));
    expect(result).toEqual([{ id: "h1", level: 1, text: "Padded" }]);
  });
});
