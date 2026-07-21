import { describe, expect, test } from "vitest";
import {
  extractWhiteboardSearchText,
  extractWhiteboardSearchTextFromSceneJson,
  type WhiteboardSearchElement,
} from "../whiteboardTextExtraction";

function textEl(text: string, overrides: Partial<WhiteboardSearchElement> = {}): WhiteboardSearchElement {
  return { type: "text", text, ...overrides };
}
function frameEl(name: string | null, overrides: Partial<WhiteboardSearchElement> = {}): WhiteboardSearchElement {
  return { type: "frame", name, ...overrides };
}

describe("extractWhiteboardSearchText", () => {
  test("an empty board produces empty text", () => {
    expect(extractWhiteboardSearchText([])).toEqual({ body: "", metadataText: "" });
  });

  test("a non-array input never throws and produces empty text", () => {
    expect(extractWhiteboardSearchText(null)).toEqual({ body: "", metadataText: "" });
    expect(extractWhiteboardSearchText(undefined)).toEqual({ body: "", metadataText: "" });
    expect(extractWhiteboardSearchText("not an array")).toEqual({ body: "", metadataText: "" });
    expect(extractWhiteboardSearchText(42)).toEqual({ body: "", metadataText: "" });
  });

  test("only deleted elements produces empty text", () => {
    const result = extractWhiteboardSearchText([textEl("hidden", { isDeleted: true })]);
    expect(result.body).toBe("");
  });

  test("plain free-standing text is extracted", () => {
    const result = extractWhiteboardSearchText([textEl("Write something")]);
    expect(result.body).toBe("Write something");
  });

  test("shape-bound text (a label with a containerId) is extracted the same as free text", () => {
    const result = extractWhiteboardSearchText([textEl("Do the work", { containerId: "shape-1" })]);
    expect(result.body).toBe("Do the work");
  });

  test("a connector label (bound text on an arrow) is extracted", () => {
    const result = extractWhiteboardSearchText([textEl("Yes", { containerId: "arrow-1" })]);
    expect(result.body).toBe("Yes");
  });

  test("a Turkish custom decision-branch label is extracted with diacritics preserved", () => {
    const result = extractWhiteboardSearchText([textEl("Onaylandı mı?", { containerId: "arrow-2" })]);
    expect(result.body).toContain("Onaylandı mı?");
  });

  test("a frame title is extracted into metadataText, not body", () => {
    const result = extractWhiteboardSearchText([frameEl("Sprint Planning")]);
    expect(result.metadataText).toBe("Sprint Planning");
    expect(result.body).toBe("");
  });

  test("a frame with no name contributes nothing", () => {
    const result = extractWhiteboardSearchText([frameEl(null)]);
    expect(result.metadataText).toBe("");
  });

  test("identical duplicate text lines are only included once", () => {
    const result = extractWhiteboardSearchText([textEl("Yes", { containerId: "a" }), textEl("Yes", { containerId: "b" })]);
    expect(result.body.split("\n").filter((l) => l === "Yes")).toHaveLength(1);
  });

  test("a page-link card's visible title is captured (only the visible text, never the raw link/uri, since this module never reads a link field at all)", () => {
    const result = extractWhiteboardSearchText([textEl("Meeting Notes", { containerId: "card-1" })]);
    expect(result.body).toBe("Meeting Notes");
  });

  test("mixes text and frame content into their respective fields", () => {
    const result = extractWhiteboardSearchText([
      textEl("Welcome"),
      frameEl("Intro"),
      textEl("Do the work", { containerId: "shape-2" }),
      frameEl("Details"),
    ]);
    expect(result.body.split("\n")).toEqual(["Welcome", "Do the work"]);
    expect(result.metadataText.split("\n")).toEqual(["Intro", "Details"]);
  });

  test("whitespace-only text contributes nothing", () => {
    const result = extractWhiteboardSearchText([textEl("   ")]);
    expect(result.body).toBe("");
  });

  test("element types other than text/frame (rectangle, arrow, image) contribute nothing on their own", () => {
    const result = extractWhiteboardSearchText([{ type: "rectangle" }, { type: "arrow" }, { type: "image" }]);
    expect(result).toEqual({ body: "", metadataText: "" });
  });
});

describe("extractWhiteboardSearchTextFromSceneJson", () => {
  test("parses a valid scene JSON string", () => {
    const sceneJson = JSON.stringify({ elements: [textEl("Hello")] });
    expect(extractWhiteboardSearchTextFromSceneJson(sceneJson).body).toBe("Hello");
  });

  test("invalid JSON never throws — returns empty text", () => {
    expect(extractWhiteboardSearchTextFromSceneJson("not valid json{{{")).toEqual({ body: "", metadataText: "" });
  });

  test("non-finite/malformed scene data (missing elements array) never throws", () => {
    expect(extractWhiteboardSearchTextFromSceneJson(JSON.stringify({ notElements: [] }))).toEqual({
      body: "",
      metadataText: "",
    });
    expect(extractWhiteboardSearchTextFromSceneJson(JSON.stringify(null))).toEqual({ body: "", metadataText: "" });
    expect(extractWhiteboardSearchTextFromSceneJson(JSON.stringify(42))).toEqual({ body: "", metadataText: "" });
  });

  test("a template-created board's element ids never influence extracted text (extraction never reads .id at all)", () => {
    // Two "different" boards sharing the exact same element ids (the
    // real, documented Phase 13 characteristic — see
    // docs/WHITEBOARD_RELEASE_READINESS.md "Template instantiation and
    // shared element ids") must still extract correctly and
    // independently; this module has no concept of element identity.
    const sceneA = JSON.stringify({ elements: [{ id: "shared-id", type: "text", text: "Board A" }] });
    const sceneB = JSON.stringify({ elements: [{ id: "shared-id", type: "text", text: "Board B" }] });
    expect(extractWhiteboardSearchTextFromSceneJson(sceneA).body).toBe("Board A");
    expect(extractWhiteboardSearchTextFromSceneJson(sceneB).body).toBe("Board B");
  });
});
