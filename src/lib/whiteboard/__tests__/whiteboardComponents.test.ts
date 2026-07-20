import { describe, expect, it } from "vitest";
import {
  COMPONENT_CATEGORIES,
  WHITEBOARD_COMPONENTS,
  computeComponentInsertPosition,
  getComponentById,
  searchComponents,
} from "../whiteboardComponents";
import { isTemplateElement } from "../templateMetadata";

describe("WHITEBOARD_COMPONENTS", () => {
  it("has no duplicate ids", () => {
    const ids = WHITEBOARD_COMPONENTS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every component has a valid category", () => {
    const validCategories = new Set(COMPONENT_CATEGORIES.map((c) => c.key));
    for (const component of WHITEBOARD_COMPONENTS) {
      expect(validCategories.has(component.category)).toBe(true);
    }
  });

  it("every component has at least one non-empty keyword", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      expect(component.keywords.length).toBeGreaterThan(0);
      for (const keyword of component.keywords) {
        expect(keyword.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("every category has at least one component", () => {
    for (const { key } of COMPONENT_CATEGORIES) {
      expect(WHITEBOARD_COMPONENTS.some((c) => c.category === key)).toBe(true);
    }
  });

  it("every component builds a structurally valid, non-empty element list", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const elements = component.build("test-prefix", 0, 0);
      expect(elements.length).toBeGreaterThan(0);
      for (const el of elements) {
        expect(typeof el.id).toBe("string");
        expect(el.id.length).toBeGreaterThan(0);
      }
    }
  });

  it("every component's own build produces unique ids within itself", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const elements = component.build("prefix", 0, 0);
      const ids = elements.map((el) => el.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("two insertions of the same component (different idPrefix) never collide", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const first = component.build("aaa", 0, 0);
      const second = component.build("bbb", 0, 0);
      const firstIds = new Set(first.map((el) => el.id));
      for (const el of second) {
        expect(firstIds.has(el.id)).toBe(false);
      }
    }
  });

  it("every shape/connector element carries real template-origin metadata, matching the customization panel's identification mechanism", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const elements = component.build("meta-check", 0, 0);
      const shapes = elements.filter((el) => el.type !== "text");
      expect(shapes.length).toBeGreaterThan(0);
      for (const shape of shapes) {
        expect(isTemplateElement(shape as never)).toBe(true);
      }
    }
  });

  it("bound text elements reference a real container id present in the same build", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const elements = component.build("bind-check", 0, 0);
      const idSet = new Set(elements.map((el) => el.id));
      const boundTexts = elements.filter((el) => el.type === "text" && (el as { containerId?: string }).containerId);
      for (const text of boundTexts) {
        const containerId = (text as { containerId?: string }).containerId!;
        expect(idSet.has(containerId)).toBe(true);
      }
    }
  });

  it("no component references a remote asset or image", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const elements = component.build("asset-check", 0, 0);
      for (const el of elements) {
        expect(el.type).not.toBe("image");
      }
    }
  });

  it("positions every element relative to the given origin (moving the origin moves the whole component)", () => {
    for (const component of WHITEBOARD_COMPONENTS) {
      const atOrigin = component.build("origin-check", 0, 0);
      const shifted = component.build("origin-check", 500, 300);
      const shapeAtOrigin = atOrigin.find((el) => el.type !== "text");
      const shapeShifted = shifted.find((el) => el.type !== "text");
      expect(shapeShifted!.x).toBe(shapeAtOrigin!.x + 500);
      expect(shapeShifted!.y).toBe(shapeAtOrigin!.y + 300);
    }
  });
});

describe("searchComponents", () => {
  it("returns everything for an empty query and 'all' category", () => {
    expect(searchComponents("", "all").length).toBe(WHITEBOARD_COMPONENTS.length);
  });

  it("filters by category", () => {
    const results = searchComponents("", "software");
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) expect(r.category).toBe("software");
  });

  it("matches by name, description, or keyword, case-insensitively", () => {
    expect(searchComponents("PERSONA", "all").some((c) => c.id === "persona-card")).toBe(true);
    expect(searchComponents("decision", "all").length).toBeGreaterThan(0);
  });

  it("returns nothing for a query that matches no component", () => {
    expect(searchComponents("zzzznonexistentzzzz", "all")).toEqual([]);
  });
});

describe("getComponentById", () => {
  it("finds a real component", () => {
    expect(getComponentById("task-card")?.name).toBe("Task card");
  });

  it("returns undefined for an unknown id", () => {
    expect(getComponentById("does-not-exist")).toBeUndefined();
  });
});

describe("computeComponentInsertPosition", () => {
  it("centers the component on the given viewport center for the first insertion", () => {
    const pos = computeComponentInsertPosition(200, 100, 1000, 600, 0);
    expect(pos.x).toBe(1000 - 100);
    expect(pos.y).toBe(600 - 50);
  });

  it("offsets successive insertions predictably", () => {
    const first = computeComponentInsertPosition(200, 100, 1000, 600, 0);
    const second = computeComponentInsertPosition(200, 100, 1000, 600, 1);
    expect(second.x).toBeGreaterThan(first.x);
    expect(second.y).toBeGreaterThan(first.y);
  });

  it("cycles the offset back to zero rather than drifting forever", () => {
    const first = computeComponentInsertPosition(200, 100, 1000, 600, 0);
    const cycled = computeComponentInsertPosition(200, 100, 1000, 600, 8);
    expect(cycled).toEqual(first);
  });
});
