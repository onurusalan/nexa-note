import { describe, expect, it } from "vitest";
import { QUICK_CONNECTOR_LABELS, removeConnectorLabel, setConnectorLabel, type LabelElement } from "../connectorLabels";
import { findDuplicateContainerLabels, findInvalidBindings, findLabelsOnInvalidContainerType, findOrphanConnectors } from "../templateValidation";
import type { TemplateElementInput } from "../templateComponents";

function arrow(id: string, overrides: Partial<LabelElement> = {}): LabelElement {
  return {
    id,
    type: "arrow",
    x: 0,
    y: 0,
    points: [
      [0, 0],
      [200, 100],
    ],
    ...overrides,
  };
}

describe("QUICK_CONNECTOR_LABELS", () => {
  it("has the exact required quick labels", () => {
    expect(QUICK_CONNECTOR_LABELS).toEqual([
      "Yes",
      "No",
      "Optional",
      "Required",
      "Depends on",
      "Data",
      "Request",
      "Response",
      "Success",
      "Failure",
    ]);
  });
});

describe("setConnectorLabel", () => {
  it("adds a real bound text element to an unlabeled arrow", () => {
    const a = arrow("a1");
    const result = setConnectorLabel([a], "a1", "Yes");
    expect(result.changedCount).toBe(1);
    const label = result.elements.find((el) => el.type === "text")!;
    expect(label.text).toBe("Yes");
    expect(label.containerId).toBe("a1");
  });

  it("creates a real reciprocal boundElements entry on the arrow", () => {
    const a = arrow("a1");
    const result = setConnectorLabel([a], "a1", "Yes");
    const updatedArrow = result.elements.find((el) => el.id === "a1")!;
    const label = result.elements.find((el) => el.type === "text")!;
    expect(updatedArrow.boundElements).toEqual([{ id: label.id, type: "text" }]);
  });

  it("positions the label at the arrow's midpoint", () => {
    const a = arrow("a1", { x: 100, y: 100, points: [[0, 0], [200, 0]] });
    const result = setConnectorLabel([a], "a1", "Yes");
    const label = result.elements.find((el) => el.type === "text")!;
    expect(label.x! + label.width! / 2).toBeCloseTo(200, 5); // 100 + 200/2
    expect(label.y! + label.height! / 2).toBeCloseTo(100, 5);
  });

  it("editing an already-labeled arrow upserts in place — same label id, new text, no duplicate", () => {
    const a = arrow("a1");
    const first = setConnectorLabel([a], "a1", "Yes");
    const second = setConnectorLabel(first.elements, "a1", "No");
    const labels = second.elements.filter((el) => el.type === "text");
    expect(labels).toHaveLength(1);
    expect(labels[0].text).toBe("No");
  });

  it("supports Turkish and Unicode text", () => {
    const a = arrow("a1");
    const result = setConnectorLabel([a], "a1", "Gerekli değil — işlem başarısız");
    const label = result.elements.find((el) => el.type === "text")!;
    expect(label.text).toBe("Gerekli değil — işlem başarısız");
  });

  it("is a no-op for empty or whitespace-only text", () => {
    const a = arrow("a1");
    const result = setConnectorLabel([a], "a1", "   ");
    expect(result.changedCount).toBe(0);
    expect(result.elements).toEqual([a]);
  });

  it("is a no-op when the target id isn't a real arrow", () => {
    const shape: LabelElement = { id: "r1", type: "rectangle", x: 0, y: 0 };
    const result = setConnectorLabel([shape], "r1", "Yes");
    expect(result.changedCount).toBe(0);
  });

  it("produces a scene that passes every relevant structural validator check", () => {
    const a = arrow("a1");
    const result = setConnectorLabel([a], "a1", "Yes");
    const elements = result.elements as unknown as TemplateElementInput[];
    expect(findInvalidBindings(elements)).toEqual([]);
    expect(findOrphanConnectors(elements)).toEqual([]);
    expect(findLabelsOnInvalidContainerType(elements)).toEqual([]);
    expect(findDuplicateContainerLabels(elements)).toEqual([]);
  });

  it("does not mutate the input array or its objects", () => {
    const a = arrow("a1");
    const originalBoundElements = a.boundElements;
    setConnectorLabel([a], "a1", "Yes");
    expect(a.boundElements).toBe(originalBoundElements);
  });
});

describe("removeConnectorLabel", () => {
  it("soft-deletes the label and clears the arrow's reciprocal reference", () => {
    const a = arrow("a1");
    const labeled = setConnectorLabel([a], "a1", "Yes");
    const result = removeConnectorLabel(labeled.elements, "a1");
    expect(result.changedCount).toBe(1);
    const label = result.elements.find((el) => el.type === "text")!;
    expect(label.isDeleted).toBe(true);
    const updatedArrow = result.elements.find((el) => el.id === "a1")!;
    expect(updatedArrow.boundElements).toEqual([]);
  });

  it("is a no-op when the arrow has no label", () => {
    const a = arrow("a1");
    const result = removeConnectorLabel([a], "a1");
    expect(result.changedCount).toBe(0);
    expect(result.elements).toEqual([a]);
  });

  it("leaves a structurally valid scene behind — no live label references a deleted arrow, and vice versa", () => {
    const a = arrow("a1");
    const labeled = setConnectorLabel([a], "a1", "Yes");
    const result = removeConnectorLabel(labeled.elements, "a1");
    const elements = result.elements as unknown as TemplateElementInput[];
    expect(findInvalidBindings(elements)).toEqual([]);
    expect(findOrphanConnectors(elements)).toEqual([]);
  });

  it("adding a new label after removing the old one does not trigger a duplicate-container-label violation", () => {
    const a = arrow("a1");
    const labeled = setConnectorLabel([a], "a1", "Yes");
    const removed = removeConnectorLabel(labeled.elements, "a1");
    const relabeled = setConnectorLabel(removed.elements, "a1", "No");
    const elements = relabeled.elements as unknown as TemplateElementInput[];
    expect(findDuplicateContainerLabels(elements)).toEqual([]);
    const liveLabels = relabeled.elements.filter((el) => el.type === "text" && !el.isDeleted);
    expect(liveLabels).toHaveLength(1);
    expect(liveLabels[0].text).toBe("No");
  });
});
