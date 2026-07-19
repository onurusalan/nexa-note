import { describe, expect, it } from "vitest";
import { WHITEBOARD_TEMPLATES } from "../templates";

describe("WHITEBOARD_TEMPLATES", () => {
  it("has between 4 and 6 templates — a curated set, not a rushed gallery", () => {
    expect(WHITEBOARD_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(WHITEBOARD_TEMPLATES.length).toBeLessThanOrEqual(6);
  });

  it("every template has a unique id, a non-empty title, and a non-empty description", () => {
    const ids = new Set<string>();
    for (const template of WHITEBOARD_TEMPLATES) {
      expect(template.title.trim().length).toBeGreaterThan(0);
      expect(template.description.trim().length).toBeGreaterThan(0);
      expect(ids.has(template.id)).toBe(false);
      ids.add(template.id);
    }
  });

  it("every template's sceneJson is valid, parseable, and has at least one real element (not just a title on an empty canvas)", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const parsed = JSON.parse(template.sceneJson) as {
        type: string;
        elements: unknown[];
      };
      expect(parsed.type).toBe("excalidraw");
      expect(Array.isArray(parsed.elements)).toBe(true);
      // More than one element — a real starter layout, not a blank
      // canvas with just a floating label.
      expect(parsed.elements.length).toBeGreaterThan(1);
    }
  });

  it("every element within a template has a unique id", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const parsed = JSON.parse(template.sceneJson) as { elements: { id: string }[] };
      const ids = new Set(parsed.elements.map((el) => el.id));
      expect(ids.size).toBe(parsed.elements.length);
    }
  });

  it("every shape element has a positive width and height", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const parsed = JSON.parse(template.sceneJson) as {
        elements: { type: string; width?: number; height?: number }[];
      };
      for (const el of parsed.elements) {
        if (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") {
          expect(el.width).toBeGreaterThan(0);
          expect(el.height).toBeGreaterThan(0);
        }
      }
    }
  });
});
