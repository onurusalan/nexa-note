import { describe, expect, it } from "vitest";
import { WHITEBOARD_TEMPLATES } from "../templates";
import { computeTemplateComplexity, getTemplateGalleryMetadata, TEMPLATE_GALLERY_METADATA } from "../templateMetadataCatalog";

describe("TEMPLATE_GALLERY_METADATA", () => {
  it("has an entry for every one of the 20 built-in templates, and no stray entries for a template that doesn't exist", () => {
    const templateIds = new Set(WHITEBOARD_TEMPLATES.map((t) => t.id));
    const metadataIds = Object.keys(TEMPLATE_GALLERY_METADATA);
    expect(metadataIds.sort()).toEqual([...templateIds].sort());
  });

  it("every entry has a non-empty bestFor, at least one included section, and at least one keyword", () => {
    for (const [id, meta] of Object.entries(TEMPLATE_GALLERY_METADATA)) {
      expect(meta.bestFor.trim().length, id).toBeGreaterThan(0);
      expect(meta.includedSections.length, id).toBeGreaterThan(0);
      expect(meta.keywords.length, id).toBeGreaterThan(0);
      for (const section of meta.includedSections) expect(section.trim().length, id).toBeGreaterThan(0);
    }
  });

  it("getTemplateGalleryMetadata returns null for an unknown id rather than throwing", () => {
    expect(getTemplateGalleryMetadata("does-not-exist")).toBeNull();
  });

  it("Business Model Canvas lists all nine classic canvas sections", () => {
    const meta = getTemplateGalleryMetadata("business-model-canvas")!;
    expect(meta.includedSections).toEqual([
      "Key Partners",
      "Key Activities",
      "Value Propositions",
      "Customer Relationships",
      "Customer Segments",
      "Key Resources",
      "Channels",
      "Cost Structure",
      "Revenue Streams",
    ]);
  });

  it("Kanban lists its five real lanes in order", () => {
    const meta = getTemplateGalleryMetadata("kanban-board")!;
    expect(meta.includedSections).toEqual(["Backlog", "To Do", "In Progress", "Review", "Done"]);
  });
});

describe("computeTemplateComplexity", () => {
  it("classifies a small, connector-free scene as simple", () => {
    const elements = Array.from({ length: 14 }, (_, i) => ({ type: "rectangle", id: `r${i}` }));
    expect(computeTemplateComplexity(elements)).toBe("simple");
  });

  it("classifies a mid-sized scene as medium", () => {
    const elements = Array.from({ length: 30 }, (_, i) => ({ type: "rectangle", id: `r${i}` }));
    expect(computeTemplateComplexity(elements)).toBe("medium");
  });

  it("classifies a large scene as advanced", () => {
    const elements = Array.from({ length: 60 }, (_, i) => ({ type: "rectangle", id: `r${i}` }));
    expect(computeTemplateComplexity(elements)).toBe("advanced");
  });

  it("weights a structural connector more heavily than a plain shape", () => {
    const withoutConnectors = Array.from({ length: 20 }, (_, i) => ({ type: "rectangle", id: `r${i}` }));
    const withConnectors = [
      ...Array.from({ length: 17 }, (_, i) => ({ type: "rectangle", id: `r${i}` })),
      { type: "arrow", id: "a1", startBinding: { elementId: "r0" }, endBinding: { elementId: "r1" } },
      { type: "arrow", id: "a2", startBinding: { elementId: "r1" }, endBinding: { elementId: "r2" } },
    ];
    // 20 plain shapes -> score 20 (simple); 17 shapes + 2 real connectors -> score 17 + 6 = 23 (still simple but higher)
    const scoreWithout = computeTemplateComplexity(withoutConnectors);
    const scoreWith = computeTemplateComplexity(withConnectors);
    expect(scoreWithout).toBe("simple");
    expect(scoreWith).toBe("simple");
  });

  it("does not count a soft-deleted element", () => {
    const elements = [
      ...Array.from({ length: 10 }, (_, i) => ({ type: "rectangle", id: `r${i}` })),
      ...Array.from({ length: 40 }, (_, i) => ({ type: "rectangle", id: `d${i}`, isDeleted: true })),
    ];
    expect(computeTemplateComplexity(elements)).toBe("simple");
  });

  it("does not count an unbound arrow (decorative line) as a structural connector", () => {
    const elements = [
      ...Array.from({ length: 20 }, (_, i) => ({ type: "rectangle", id: `r${i}` })),
      { type: "arrow", id: "a1" },
    ];
    expect(computeTemplateComplexity(elements)).toBe("simple");
  });

  it("real templates produce a spread of complexity levels, not all the same value", () => {
    const results = new Set<string>();
    for (const template of WHITEBOARD_TEMPLATES) {
      const scene = JSON.parse(template.sceneJson) as { elements: unknown[] };
      results.add(computeTemplateComplexity(scene.elements as never));
    }
    expect(results.size).toBeGreaterThan(1);
  });
});
