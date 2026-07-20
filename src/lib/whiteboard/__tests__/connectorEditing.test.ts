import { describe, expect, it } from "vitest";
import { applyConnectorPreset, reverseConnectorDirection, type ConnectorElement } from "../connectorEditing";
import { COLOR_FAMILIES, CONNECTOR_PRESETS, CONNECTOR_UI_PRESETS } from "../designTokens";

function arrow(id: string, overrides: Partial<ConnectorElement> = {}): ConnectorElement {
  return {
    id,
    type: "arrow",
    x: 0,
    y: 0,
    points: [
      [0, 0],
      [100, 50],
    ],
    startBinding: { elementId: "a", focus: 0, gap: 4 },
    endBinding: { elementId: "b", focus: 0, gap: 4 },
    startArrowhead: null,
    endArrowhead: "arrow",
    ...overrides,
  };
}

function shape(id: string): ConnectorElement {
  return { id, type: "rectangle", x: 0, y: 0 };
}

describe("CONNECTOR_UI_PRESETS", () => {
  it("has exactly the 7 named presets, each mapped to a real CONNECTOR_PRESETS key", () => {
    expect(CONNECTOR_UI_PRESETS.length).toBe(7);
    const labels = CONNECTOR_UI_PRESETS.map((p) => p.label);
    expect(labels).toEqual(["Standard", "Soft Curved", "Orthogonal", "Dashed Dependency", "Emphasis", "Decision Branch", "Association"]);
    for (const preset of CONNECTOR_UI_PRESETS) {
      expect(CONNECTOR_PRESETS[preset.id]).toBeTruthy();
    }
  });
});

describe("applyConnectorPreset", () => {
  it("restyles every selected arrow", () => {
    const a1 = arrow("a1");
    const a2 = arrow("a2");
    const result = applyConnectorPreset([a1, a2], "emphasis", new Set(["a1", "a2"]));
    expect(result.changedCount).toBe(2);
    for (const el of result.elements) {
      expect(el.strokeColor).toBe(COLOR_FAMILIES.red.accent);
      expect(el.strokeWidth).toBe(4);
      expect(el.endArrowhead).toBe("triangle");
    }
  });

  it("never touches an unselected arrow", () => {
    const a1 = arrow("a1");
    const a2 = arrow("a2");
    const result = applyConnectorPreset([a1, a2], "emphasis", new Set(["a1"]));
    expect(result.changedCount).toBe(1);
    expect(result.elements[1]).toBe(a2);
  });

  it("skips a non-arrow element even if its id is selected", () => {
    const rect = shape("r1");
    const result = applyConnectorPreset([rect], "emphasis", new Set(["r1"]));
    expect(result.changedCount).toBe(0);
    expect(result.elements[0]).toBe(rect);
  });

  it("softCurved sets roundness; every other non-curved preset clears it", () => {
    const a1 = arrow("a1", { roundness: { type: 3 } });
    const curved = applyConnectorPreset([a1], "softCurved", new Set(["a1"]));
    expect(curved.elements[0].roundness).toEqual({ type: 2 });

    const standard = applyConnectorPreset([a1], "primaryArrow", new Set(["a1"]));
    expect(standard.elements[0].roundness).toBeNull();
  });

  it("orthogonal sets elbowed: true; every other preset sets elbowed: false", () => {
    const a1 = arrow("a1");
    const ortho = applyConnectorPreset([a1], "orthogonal", new Set(["a1"]));
    expect(ortho.elements[0].elbowed).toBe(true);

    const standard = applyConnectorPreset([a1], "primaryArrow", new Set(["a1"]));
    expect(standard.elements[0].elbowed).toBe(false);
  });

  it("never touches points, bindings, or id — only style fields", () => {
    const a1 = arrow("a1");
    const result = applyConnectorPreset([a1], "dashedDependency", new Set(["a1"]));
    const restyled = result.elements[0];
    expect(restyled.id).toBe(a1.id);
    expect(restyled.points).toEqual(a1.points);
    expect(restyled.startBinding).toEqual(a1.startBinding);
    expect(restyled.endBinding).toEqual(a1.endBinding);
  });

  it("does not mutate the input array or its objects", () => {
    const a1 = arrow("a1");
    const originalColor = a1.strokeColor;
    applyConnectorPreset([a1], "emphasis", new Set(["a1"]));
    expect(a1.strokeColor).toBe(originalColor);
  });
});

describe("reverseConnectorDirection", () => {
  it("swaps startBinding and endBinding", () => {
    const a1 = arrow("a1");
    const result = reverseConnectorDirection([a1], "a1");
    expect(result.changedCount).toBe(1);
    expect(result.elements[0].startBinding).toEqual({ elementId: "b", focus: 0, gap: 4 });
    expect(result.elements[0].endBinding).toEqual({ elementId: "a", focus: 0, gap: 4 });
  });

  it("swaps startArrowhead and endArrowhead", () => {
    const a1 = arrow("a1", { startArrowhead: null, endArrowhead: "arrow" });
    const result = reverseConnectorDirection([a1], "a1");
    expect(result.elements[0].startArrowhead).toBe("arrow");
    expect(result.elements[0].endArrowhead).toBeNull();
  });

  it("keeps the connector's absolute start/end scene positions swapped, not the visual line moved", () => {
    const a1 = arrow("a1", { x: 10, y: 20, points: [[0, 0], [100, 50]] });
    const originalStart = { x: a1.x + a1.points![0][0], y: a1.y + a1.points![0][1] };
    const originalEnd = { x: a1.x + a1.points![1][0], y: a1.y + a1.points![1][1] };

    const result = reverseConnectorDirection([a1], "a1");
    const reversed = result.elements[0];
    const newStart = { x: reversed.x + reversed.points![0][0], y: reversed.y + reversed.points![0][1] };
    const newEnd = { x: reversed.x + reversed.points![reversed.points!.length - 1][0], y: reversed.y + reversed.points![reversed.points!.length - 1][1] };

    expect(newStart).toEqual(originalEnd);
    expect(newEnd).toEqual(originalStart);
  });

  it("does nothing to an unrelated arrow or a non-arrow element", () => {
    const a1 = arrow("a1");
    const a2 = arrow("a2");
    const rect = shape("r1");
    const result = reverseConnectorDirection([a1, a2, rect], "a1");
    expect(result.elements[1]).toBe(a2);
    expect(result.elements[2]).toBe(rect);
  });

  it("is a no-op for an arrow with fewer than 2 points", () => {
    const degenerate = arrow("a1", { points: [[0, 0]] });
    const result = reverseConnectorDirection([degenerate], "a1");
    expect(result.changedCount).toBe(0);
    expect(result.elements[0]).toBe(degenerate);
  });
});
