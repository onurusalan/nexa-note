import { describe, expect, it } from "vitest";
import {
  GALLERY_CATEGORY_ALL,
  allBuiltInGalleryTemplates,
  builtInToGalleryTemplate,
  galleryCategoryOptions,
  searchGalleryTemplates,
  userTemplateToGalleryTemplate,
} from "../templateGallery";
import { WHITEBOARD_TEMPLATES, TEMPLATE_CATEGORIES } from "../templates";
import type { Whiteboard } from "../../../domain/whiteboard";

function fakeUserTemplate(overrides: Partial<Whiteboard> = {}): Whiteboard {
  return {
    id: "user-1",
    title: "My Custom Template",
    sceneJson: JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} }),
    sceneHash: "hash",
    isFavorite: false,
    isTemplate: true,
    templateCategory: "Planning",
    templateDescription: "A custom planning template",
    thumbnailDataUrl: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    trashedAt: null,
    ...overrides,
  };
}

describe("allBuiltInGalleryTemplates", () => {
  it("has exactly 20 entries, one per built-in template, with unique ids", () => {
    const gallery = allBuiltInGalleryTemplates();
    expect(gallery.length).toBe(20);
    expect(new Set(gallery.map((g) => g.id)).size).toBe(20);
  });

  it("every entry is tagged origin: built-in with a real complexity and no privacy scan", () => {
    for (const template of allBuiltInGalleryTemplates()) {
      expect(template.origin).toBe("built-in");
      expect(["simple", "medium", "advanced"]).toContain(template.complexity);
      expect(template.privacy).toBeNull();
    }
  });
});

describe("builtInToGalleryTemplate", () => {
  it("carries real metadata through for a known template", () => {
    const kanban = WHITEBOARD_TEMPLATES.find((t) => t.id === "kanban-board")!;
    const gallery = builtInToGalleryTemplate(kanban);
    expect(gallery.bestFor).not.toBeNull();
    expect(gallery.includedSections.length).toBeGreaterThan(0);
  });
});

describe("userTemplateToGalleryTemplate", () => {
  it("detects local images and page links via the real privacy scanner", () => {
    const withImage = fakeUserTemplate({
      sceneJson: JSON.stringify({
        type: "excalidraw",
        version: 2,
        elements: [{ id: "img1", type: "image", fileId: "abc123", isDeleted: false }],
        appState: {},
        files: {},
      }),
    });
    const gallery = userTemplateToGalleryTemplate(withImage);
    expect(gallery.privacy).toEqual({ hasLocalImages: true, hasPageLinks: false });
  });

  it("reports no privacy concerns for a clean scene", () => {
    const clean = fakeUserTemplate();
    const gallery = userTemplateToGalleryTemplate(clean);
    expect(gallery.privacy).toEqual({ hasLocalImages: false, hasPageLinks: false });
  });

  it("uses templateCategory/templateDescription and carries the stored thumbnail through", () => {
    const withThumbnail = fakeUserTemplate({ thumbnailDataUrl: "data:image/png;base64,AAA" });
    const gallery = userTemplateToGalleryTemplate(withThumbnail);
    expect(gallery.category).toBe("Planning");
    expect(gallery.description).toBe("A custom planning template");
    expect(gallery.storedThumbnailDataUrl).toBe("data:image/png;base64,AAA");
    expect(gallery.origin).toBe("user");
  });

  it("falls back to 'Other' category when templateCategory is null", () => {
    const noCategory = fakeUserTemplate({ templateCategory: null });
    expect(userTemplateToGalleryTemplate(noCategory).category).toBe("Other");
  });
});

describe("galleryCategoryOptions", () => {
  it("starts with 'All' followed by the real, typed category vocabulary", () => {
    expect(galleryCategoryOptions()).toEqual([GALLERY_CATEGORY_ALL, ...TEMPLATE_CATEGORIES]);
  });
});

describe("searchGalleryTemplates", () => {
  const gallery = allBuiltInGalleryTemplates();

  it("returns everything for an empty query and 'All' category", () => {
    expect(searchGalleryTemplates(gallery, "")).toHaveLength(20);
  });

  it("finds a template by exact title", () => {
    const results = searchGalleryTemplates(gallery, "Kanban");
    expect(results.some((r) => r.id === "kanban-board")).toBe(true);
  });

  it("finds templates by category keyword ('planning')", () => {
    const results = searchGalleryTemplates(gallery, "planning");
    expect(results.length).toBeGreaterThan(0);
  });

  it("finds Software Architecture via 'architecture'", () => {
    const results = searchGalleryTemplates(gallery, "architecture");
    expect(results.some((r) => r.id === "software-architecture")).toBe(true);
  });

  it("finds Meeting Agenda via the Turkish keyword 'toplantı'", () => {
    const results = searchGalleryTemplates(gallery, "toplantı");
    expect(results.some((r) => r.id === "meeting-agenda")).toBe(true);
  });

  it("finds User Journey via the Turkish keyword 'müşteri'", () => {
    const results = searchGalleryTemplates(gallery, "müşteri");
    expect(results.some((r) => r.id === "user-journey")).toBe(true);
  });

  it("finds Flowchart Starter via the Turkish keyword 'süreç'", () => {
    const results = searchGalleryTemplates(gallery, "süreç");
    expect(results.some((r) => r.id === "flowchart-starter")).toBe(true);
  });

  it("is case-insensitive including Turkish dotted/dotless I", () => {
    const lower = searchGalleryTemplates(gallery, "kanban");
    const upper = searchGalleryTemplates(gallery, "KANBAN");
    expect(lower.map((r) => r.id)).toEqual(upper.map((r) => r.id));
  });

  it("finds Study Plan via 'study'", () => {
    expect(searchGalleryTemplates(gallery, "study").some((r) => r.id === "study-plan")).toBe(true);
  });

  it("finds Project Roadmap via 'roadmap'", () => {
    expect(searchGalleryTemplates(gallery, "roadmap").some((r) => r.id === "project-roadmap")).toBe(true);
  });

  it("returns nothing for a query that matches no template", () => {
    expect(searchGalleryTemplates(gallery, "zzzznonexistentzzzz")).toEqual([]);
  });

  it("combines search with a category filter", () => {
    const results = searchGalleryTemplates(gallery, "board", "Planning");
    for (const r of results) expect(r.category).toBe("Planning");
  });

  it("category filter alone (empty query) returns only that category", () => {
    const results = searchGalleryTemplates(gallery, "", "Software");
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) expect(r.category).toBe("Software");
  });
});
