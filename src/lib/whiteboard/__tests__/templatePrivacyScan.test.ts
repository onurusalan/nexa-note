import { describe, expect, it } from "vitest";
import {
  scanSceneForPrivacyConcerns,
  stripLocalImages,
  stripPageLinks,
} from "../templatePrivacyScan";

function scene(elements: unknown[]): string {
  return JSON.stringify({ type: "excalidraw", version: 2, elements, appState: {}, files: {} });
}

describe("scanSceneForPrivacyConcerns", () => {
  it("returns zero counts for a scene with no links or images", () => {
    const s = scene([{ type: "rectangle", id: "r1" }]);
    expect(scanSceneForPrivacyConcerns(s)).toEqual({ pageLinkCount: 0, localImageCount: 0 });
  });

  it("counts an element with a real nexanote://page/ link", () => {
    const s = scene([
      { type: "rectangle", id: "r1", link: "nexanote://page/11111111-1111-4111-8111-111111111111" },
      { type: "rectangle", id: "r2" },
    ]);
    expect(scanSceneForPrivacyConcerns(s)).toEqual({ pageLinkCount: 1, localImageCount: 0 });
  });

  it("does not count a real external http link", () => {
    const s = scene([{ type: "rectangle", id: "r1", link: "https://example.com" }]);
    expect(scanSceneForPrivacyConcerns(s)).toEqual({ pageLinkCount: 0, localImageCount: 0 });
  });

  it("counts image elements referencing a local fileId", () => {
    const s = scene([
      { type: "image", id: "img1", fileId: "file-1" },
      { type: "image", id: "img2", fileId: "file-2" },
      { type: "rectangle", id: "r1" },
    ]);
    expect(scanSceneForPrivacyConcerns(s)).toEqual({ pageLinkCount: 0, localImageCount: 2 });
  });

  it("ignores deleted elements", () => {
    const s = scene([
      { type: "image", id: "img1", fileId: "file-1", isDeleted: true },
      { type: "rectangle", id: "r1", link: "nexanote://page/11111111-1111-4111-8111-111111111111", isDeleted: true },
    ]);
    expect(scanSceneForPrivacyConcerns(s)).toEqual({ pageLinkCount: 0, localImageCount: 0 });
  });

  it("returns zero counts for malformed scene JSON rather than throwing", () => {
    expect(scanSceneForPrivacyConcerns("not json")).toEqual({ pageLinkCount: 0, localImageCount: 0 });
    expect(scanSceneForPrivacyConcerns(JSON.stringify({ elements: "not an array" }))).toEqual({
      pageLinkCount: 0,
      localImageCount: 0,
    });
  });
});

describe("stripPageLinks", () => {
  it("nulls out only page-link .link fields, leaving other elements/links untouched", () => {
    const s = scene([
      { type: "rectangle", id: "r1", link: "nexanote://page/11111111-1111-4111-8111-111111111111" },
      { type: "rectangle", id: "r2", link: "https://example.com" },
      { type: "rectangle", id: "r3" },
    ]);
    const stripped = JSON.parse(stripPageLinks(s)) as { elements: { id: string; link: unknown }[] };
    expect(stripped.elements.find((e) => e.id === "r1")!.link).toBeNull();
    expect(stripped.elements.find((e) => e.id === "r2")!.link).toBe("https://example.com");
    expect(stripped.elements.find((e) => e.id === "r3")!.link).toBeUndefined();
  });

  it("returns the exact same string when there's nothing to strip", () => {
    const s = scene([{ type: "rectangle", id: "r1" }]);
    expect(stripPageLinks(s)).toBe(s);
  });

  it("returns the input unchanged for malformed JSON", () => {
    expect(stripPageLinks("not json")).toBe("not json");
  });
});

describe("stripLocalImages", () => {
  it("removes image elements entirely, keeping everything else", () => {
    const s = scene([
      { type: "image", id: "img1", fileId: "file-1" },
      { type: "rectangle", id: "r1" },
    ]);
    const stripped = JSON.parse(stripLocalImages(s)) as { elements: { id: string; type: string }[] };
    expect(stripped.elements.map((e) => e.id)).toEqual(["r1"]);
  });

  it("returns the exact same string when there are no image elements", () => {
    const s = scene([{ type: "rectangle", id: "r1" }]);
    expect(stripLocalImages(s)).toBe(s);
  });

  it("returns the input unchanged for malformed JSON", () => {
    expect(stripLocalImages("not json")).toBe("not json");
  });
});
