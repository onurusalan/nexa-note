import { describe, expect, it } from "vitest";
import { computeVersionDiffSummary } from "../versionDiff";
import type { EditorBlock } from "../../domain/pageContent";

function paragraph(text: string): EditorBlock {
  return {
    id: "b",
    type: "paragraph",
    props: {},
    content: [{ type: "text", text, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

function imageBlock(): EditorBlock {
  return { id: "img", type: "image", props: { url: "" }, content: "none", children: [] } as unknown as EditorBlock;
}

describe("computeVersionDiffSummary", () => {
  it("reports no title change when titles match", () => {
    const summary = computeVersionDiffSummary("Title", [], "Title", []);
    expect(summary.titleChanged).toBe(false);
  });

  it("reports a title change when titles differ", () => {
    const summary = computeVersionDiffSummary("New Title", [], "Old Title", []);
    expect(summary.titleChanged).toBe(true);
  });

  it("computes a positive word count delta when current has more words", () => {
    const summary = computeVersionDiffSummary(
      "T",
      [paragraph("one two three")],
      "T",
      [paragraph("one")],
    );
    expect(summary.wordCountDelta).toBe(2);
  });

  it("computes a negative word count delta when current has fewer words", () => {
    const summary = computeVersionDiffSummary("T", [paragraph("one")], "T", [paragraph("one two three")]);
    expect(summary.wordCountDelta).toBe(-2);
  });

  it("computes block count delta including nested children", () => {
    const nested = {
      id: "parent",
      type: "paragraph",
      props: {},
      content: [],
      children: [paragraph("child")],
    } as unknown as EditorBlock;
    const summary = computeVersionDiffSummary("T", [nested], "T", []);
    expect(summary.blockCountDelta).toBe(2); // parent + child
  });

  it("computes attachment count delta", () => {
    const summary = computeVersionDiffSummary("T", [imageBlock(), imageBlock()], "T", [imageBlock()]);
    expect(summary.attachmentCountDelta).toBe(1);
  });

  it("reports zero deltas for identical content", () => {
    const blocks = [paragraph("same")];
    const summary = computeVersionDiffSummary("T", blocks, "T", blocks);
    expect(summary).toEqual({
      titleChanged: false,
      wordCountDelta: 0,
      blockCountDelta: 0,
      attachmentCountDelta: 0,
    });
  });
});
