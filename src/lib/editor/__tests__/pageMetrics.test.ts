import { describe, expect, it } from "vitest";
import { computePageMetrics, countWords, countWordsFallback } from "../pageMetrics";
import type { EditorBlock } from "../../../domain/pageContent";

function paragraph(id: string, text: string): unknown {
  return {
    id,
    type: "paragraph",
    props: {},
    content: text.length > 0 ? [{ type: "text", text, styles: {} }] : [],
    children: [],
  };
}

function attachment(id: string, type: "image" | "pdf" | "genericFile" | "audioNote" | "whiteboardNote"): unknown {
  return { id, type, props: {}, content: "none", children: [] };
}

function blocks(...items: unknown[]): EditorBlock[] {
  return items as unknown as EditorBlock[];
}

describe("countWords", () => {
  it("counts plain English words", () => {
    expect(countWords("the quick brown fox")).toBe(4);
  });

  it("counts Turkish words, including agglutinated forms, as whole words", () => {
    expect(countWords("İstanbul'da güzel bir gün geçirdik")).toBe(5);
  });

  it("returns 0 for empty text", () => {
    expect(countWords("")).toBe(0);
  });

  it("returns 0 for whitespace-only text", () => {
    expect(countWords("   \n\t  ")).toBe(0);
  });

  it("counts mixed Turkish/English text", () => {
    expect(countWords("merhaba world, ışık ve light")).toBe(5);
  });

  it("falls back to whitespace splitting when Intl.Segmenter is unavailable", () => {
    const original = Intl.Segmenter;
    // @ts-expect-error deliberately simulating an environment without Intl.Segmenter
    delete Intl.Segmenter;
    try {
      expect(countWords("hello world ışık")).toBe(3);
    } finally {
      (Intl as unknown as { Segmenter: unknown }).Segmenter = original;
    }
  });

  it("falls back to whitespace splitting when Intl.Segmenter throws", () => {
    const original = Intl.Segmenter;
    (Intl as unknown as { Segmenter: unknown }).Segmenter = class {
      constructor() {
        throw new Error("simulated failure");
      }
    };
    try {
      expect(countWords("hello world ışık")).toBe(3);
    } finally {
      (Intl as unknown as { Segmenter: unknown }).Segmenter = original;
    }
  });
});

describe("countWordsFallback", () => {
  it("splits on whitespace and ignores empty segments", () => {
    expect(countWordsFallback("  hello   world  ")).toBe(2);
  });

  it("returns 0 for empty or whitespace-only text", () => {
    expect(countWordsFallback("")).toBe(0);
    expect(countWordsFallback("   ")).toBe(0);
  });

  it("counts Turkish text the same as English by whitespace splitting", () => {
    expect(countWordsFallback("ışık süreç çalışmak")).toBe(3);
  });
});

describe("computePageMetrics", () => {
  it("returns all-zero metrics for an empty document", () => {
    const result = computePageMetrics(blocks(paragraph("p1", "")));
    expect(result.wordCount).toBe(0);
    expect(result.characterCount).toBe(0);
    expect(result.readingTimeMinutes).toBe(0);
    expect(result.attachmentCount).toBe(0);
    expect(result.audioCount).toBe(0);
    expect(result.whiteboardCount).toBe(0);
  });

  it("counts words and characters from real paragraph text", () => {
    const result = computePageMetrics(blocks(paragraph("p1", "hello world")));
    expect(result.wordCount).toBe(2);
    expect(result.characterCount).toBe("hello world".length);
  });

  it("estimates reading time at roughly 200 words per minute, floored at 1", () => {
    const longText = Array.from({ length: 250 }, () => "word").join(" ");
    const result = computePageMetrics(blocks(paragraph("p1", longText)));
    expect(result.wordCount).toBe(250);
    expect(result.readingTimeMinutes).toBe(1);

    const veryLongText = Array.from({ length: 900 }, () => "word").join(" ");
    const longResult = computePageMetrics(blocks(paragraph("p2", veryLongText)));
    expect(longResult.readingTimeMinutes).toBe(5);
  });

  it("counts a single word as at least 1 minute of reading time", () => {
    const result = computePageMetrics(blocks(paragraph("p1", "hello")));
    expect(result.readingTimeMinutes).toBe(1);
  });

  it("counts image/pdf/genericFile blocks as attachments", () => {
    const result = computePageMetrics(
      blocks(attachment("a1", "image"), attachment("a2", "pdf"), attachment("a3", "genericFile")),
    );
    expect(result.attachmentCount).toBe(3);
    expect(result.audioCount).toBe(0);
    expect(result.whiteboardCount).toBe(0);
  });

  it("counts audioNote and whiteboardNote blocks separately from attachments", () => {
    const result = computePageMetrics(blocks(attachment("a1", "audioNote"), attachment("a2", "whiteboardNote")));
    expect(result.attachmentCount).toBe(0);
    expect(result.audioCount).toBe(1);
    expect(result.whiteboardCount).toBe(1);
  });

  it("counts blocks nested inside children", () => {
    const nested = { ...(paragraph("p1", "outer") as object), children: [paragraph("p2", "inner text")] };
    const result = computePageMetrics(blocks(nested));
    expect(result.wordCount).toBe(3);
  });

  it("never counts attachment UUIDs, file paths, or runtime labels as words", () => {
    const result = computePageMetrics(blocks(attachment("11111111-1111-4111-8111-111111111111", "image")));
    expect(result.wordCount).toBe(0);
    expect(result.characterCount).toBe(0);
  });
});
