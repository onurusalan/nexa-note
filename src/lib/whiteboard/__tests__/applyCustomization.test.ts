import { describe, expect, it } from "vitest";
import { applyCustomization, resetTemplateStyling, type CustomizableElement } from "../applyCustomization";
import { getStylePreset } from "../customizationPresets";
import { createCard, createConnector } from "../templateComponents";

const professional = getStylePreset("professional")!;
const darkPresentation = getStylePreset("dark-presentation")!;

function asElements(...groups: unknown[][]): CustomizableElement[] {
  return groups.flat() as CustomizableElement[];
}

describe("applyCustomization", () => {
  it("restyles every tagged shape/text in whole-scene scope", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "Task", colorFamily: "blue" });
    const elements = asElements(card);
    const result = applyCustomization({ elements, preset: darkPresentation, scope: "whole-scene" });
    expect(result.changedCount).toBe(2); // shape + bound text
    const [shape, text] = result.elements;
    expect(shape.backgroundColor).not.toBe(card[0].backgroundColor);
    expect(text.strokeColor).toBe("#ffffff");
    expect(result.viewBackgroundColor).toBe(darkPresentation.canvasBackground);
  });

  it("never touches an untagged element (a raster image, a hand-drawn shape)", () => {
    const untagged: CustomizableElement = {
      id: "img1",
      type: "image",
      backgroundColor: "transparent",
      strokeColor: "#000000",
    };
    const result = applyCustomization({ elements: [untagged], preset: darkPresentation, scope: "whole-scene" });
    expect(result.elements[0]).toBe(untagged); // same reference — untouched
    expect(result.changedCount).toBe(0);
  });

  it("selection scope only restyles elements whose id is in selectedIds", () => {
    const cardA = createCard({ id: "a", x: 0, y: 0, width: 100, height: 60, title: "A", colorFamily: "blue" });
    const cardB = createCard({ id: "b", x: 200, y: 0, width: 100, height: 60, title: "B", colorFamily: "blue" });
    const elements = asElements(cardA, cardB);
    const result = applyCustomization({
      elements,
      preset: darkPresentation,
      scope: "selection",
      selectedIds: new Set(["a", "a-label"]),
    });
    const shapeA = result.elements.find((e) => e.id === "a")!;
    const shapeB = result.elements.find((e) => e.id === "b")!;
    expect(shapeA.backgroundColor).not.toBe(cardA[0].backgroundColor);
    expect(shapeB.backgroundColor).toBe(cardB[0].backgroundColor); // untouched
  });

  it("selection scope does not restyle a tagged element that isn't selected", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 100, height: 60, title: "A", colorFamily: "blue" });
    const result = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "selection", selectedIds: new Set() });
    expect(result.changedCount).toBe(0);
  });

  it("only sets viewBackgroundColor for whole-scene scope, never selection/template scope", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 100, height: 60, title: "A", colorFamily: "blue" });
    const selectionResult = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "selection", selectedIds: new Set(["c1"]) });
    const templateResult = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "template" });
    expect(selectionResult.viewBackgroundColor).toBeNull();
    expect(templateResult.viewBackgroundColor).toBeNull();
  });

  it("never mutates position, size, bindings, or ids — only style properties change", () => {
    const cardA = createCard({ id: "a", x: 10, y: 20, width: 150, height: 80, title: "A", colorFamily: "blue" });
    const cardB = createCard({ id: "b", x: 300, y: 20, width: 150, height: 80, title: "B", colorFamily: "green" });
    const [arrow] = createConnector("arrow1", [160, 60], [300, 60]);
    const elements = asElements(cardA, cardB, [arrow]);
    const result = applyCustomization({ elements, preset: professional, scope: "whole-scene" });
    for (let i = 0; i < elements.length; i += 1) {
      const before = elements[i];
      const after = result.elements[i];
      expect(after.id).toBe(before.id);
      expect(after.x).toBe(before.x);
      expect(after.y).toBe(before.y);
      expect(after.width).toBe(before.width);
      expect(after.height).toBe(before.height);
      expect(after.containerId).toBe(before.containerId);
      expect(after.boundElements).toEqual(before.boundElements);
    }
  });

  it("preserves user text content — restyling never changes what a text element says", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "User-edited title", colorFamily: "blue" });
    const result = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "whole-scene" });
    const text = result.elements.find((e) => e.type === "text")!;
    expect(text.text).toBe("User-edited title");
  });

  it("does not mutate the input elements array or its objects", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "Task", colorFamily: "blue" });
    const originalBackground = card[0].backgroundColor;
    applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "whole-scene" });
    expect(card[0].backgroundColor).toBe(originalBackground);
  });
});

describe("resetTemplateStyling", () => {
  it("restores a preset-customized element back to its original color family", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "Task", colorFamily: "blue" });
    const customized = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "whole-scene" });
    const reset = resetTemplateStyling(customized.elements, "whole-scene");
    expect(reset.elements[0].backgroundColor).toBe(card[0].backgroundColor);
    expect(reset.elements[1].strokeColor).toBe(card[1].strokeColor);
  });

  it("is idempotent — resetting an already-original scene reports zero real change in value", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "Task", colorFamily: "green" });
    const reset = resetTemplateStyling(asElements(card), "whole-scene");
    expect(reset.elements[0].backgroundColor).toBe(card[0].backgroundColor);
    expect(reset.elements[0].strokeColor).toBe(card[0].strokeColor);
  });

  it("never touches an untagged element", () => {
    const untagged: CustomizableElement = { id: "img1", type: "image", backgroundColor: "transparent" };
    const reset = resetTemplateStyling([untagged], "whole-scene");
    expect(reset.elements[0]).toBe(untagged);
  });

  it("preserves text content while resetting style", () => {
    const card = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "My real content", colorFamily: "blue" });
    const customized = applyCustomization({ elements: asElements(card), preset: darkPresentation, scope: "whole-scene" });
    const reset = resetTemplateStyling(customized.elements, "whole-scene");
    const text = reset.elements.find((e) => e.type === "text")!;
    expect(text.text).toBe("My real content");
  });

  it("respects scope the same way applyCustomization does", () => {
    const cardA = createCard({ id: "a", x: 0, y: 0, width: 100, height: 60, title: "A", colorFamily: "blue" });
    const cardB = createCard({ id: "b", x: 200, y: 0, width: 100, height: 60, title: "B", colorFamily: "blue" });
    const customized = applyCustomization({ elements: asElements(cardA, cardB), preset: darkPresentation, scope: "whole-scene" });
    const reset = resetTemplateStyling(customized.elements, "selection", new Set(["a"]));
    const shapeA = reset.elements.find((e) => e.id === "a")!;
    const shapeB = reset.elements.find((e) => e.id === "b")!;
    expect(shapeA.backgroundColor).toBe(cardA[0].backgroundColor); // reset
    expect(shapeB.backgroundColor).not.toBe(cardB[0].backgroundColor); // still customized
  });
});
