import { describe, expect, it } from "vitest";
import {
  createDecisionBranch,
  defaultLabelText,
  defaultTargetText,
  detectOrientation,
  findSafeBranchPosition,
  isDecisionNode,
} from "../decisionBranches";
import { createCard, createConnector, createDecisionNode, bindConnector, type TemplateElementInput } from "../templateComponents";
import { validateScene } from "../templateValidation";

function decisionNode(id: string, x: number, y: number): TemplateElementInput[] {
  return createDecisionNode(id, x, y, 220, 110, "Ready?", "yellow");
}

describe("isDecisionNode", () => {
  it("recognizes a real decision node built by createDecisionNode", () => {
    const [shape] = decisionNode("d1", 0, 0);
    expect(isDecisionNode(shape)).toBe(true);
  });

  it("rejects a normal process card (a different shape preset)", () => {
    const [shape] = createCard({ id: "p1", x: 0, y: 0, width: 200, height: 80, title: "Do the work", colorFamily: "blue" });
    expect(isDecisionNode(shape)).toBe(false);
  });

  it("rejects a plain diamond with no NexaNote metadata (imported/hand-drawn)", () => {
    const plainDiamond: TemplateElementInput = { type: "diamond", id: "d2", x: 0, y: 0, width: 100, height: 100 };
    expect(isDecisionNode(plainDiamond)).toBe(false);
  });

  it("rejects text, images, and undefined", () => {
    expect(isDecisionNode({ type: "text", id: "t1", x: 0, y: 0 } as TemplateElementInput)).toBe(false);
    expect(isDecisionNode(undefined)).toBe(false);
  });
});

describe("detectOrientation", () => {
  it("falls back to horizontal with no existing connectors", () => {
    const [shape] = decisionNode("d1", 0, 0);
    expect(detectOrientation([shape], "d1")).toBe("horizontal");
  });

  it("detects horizontal when a bound connector's other end is mostly to the side", () => {
    const [shape] = decisionNode("d1", 0, 0);
    const [other] = createCard({ id: "o1", x: 500, y: 10, width: 100, height: 50, title: "X", colorFamily: "blue" });
    const [arrow] = createConnector("a1", [220, 55], [500, 35], "primaryArrow");
    const elements = [shape, other, arrow];
    bindConnector(elements, "a1", "d1", "o1");
    expect(detectOrientation(elements, "d1")).toBe("horizontal");
  });

  it("detects vertical when a bound connector's other end is mostly below", () => {
    const [shape] = decisionNode("d1", 0, 0);
    const [other] = createCard({ id: "o1", x: 10, y: 500, width: 100, height: 50, title: "X", colorFamily: "blue" });
    const [arrow] = createConnector("a1", [110, 110], [60, 500], "primaryArrow");
    const elements = [shape, other, arrow];
    bindConnector(elements, "a1", "d1", "o1");
    expect(detectOrientation(elements, "d1")).toBe("vertical");
  });
});

describe("findSafeBranchPosition", () => {
  it("uses the preferred position when nothing is in the way", () => {
    const [node] = decisionNode("d1", 0, 0);
    const preferred = { x: 400, y: 0 };
    const alternate = { x: 400, y: 200 };
    const result = findSafeBranchPosition([node], node, preferred, alternate);
    expect(result).toEqual(preferred);
  });

  it("is deterministic — the same scene always produces the same result", () => {
    const [node] = decisionNode("d1", 0, 0);
    const [obstacle] = createCard({ id: "o1", x: 400, y: 0, width: 220, height: 90, title: "In the way", colorFamily: "red" });
    const preferred = { x: 400, y: 0 };
    const alternate = { x: 400, y: 300 };
    const first = findSafeBranchPosition([node, obstacle], node, preferred, alternate);
    const second = findSafeBranchPosition([node, obstacle], node, preferred, alternate);
    expect(first).toEqual(second);
  });

  it("avoids an obstacle at the preferred position by trying a later candidate", () => {
    const [node] = decisionNode("d1", 0, 0);
    const [obstacle] = createCard({ id: "o1", x: 400, y: 0, width: 220, height: 90, title: "In the way", colorFamily: "red" });
    const preferred = { x: 400, y: 0 };
    const alternate = { x: 400, y: 300 };
    const result = findSafeBranchPosition([node, obstacle], node, preferred, alternate);
    expect(result).not.toEqual(preferred);
  });
});

describe("createDecisionBranch", () => {
  function baseScene() {
    return decisionNode("d1", 400, 200);
  }

  it("creates a real target node, a real bound connector, and a real bound label", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    expect(result.error).toBeNull();
    expect(result.targetNodeId).toBe("branch-1-target");
    expect(result.connectorId).toBe("branch-1-arrow");

    const target = result.elements.find((el) => el.id === "branch-1-target")!;
    expect(target.type).toBe("rectangle");
    const targetTitle = result.elements.find((el) => el.containerId === "branch-1-target" && el.type === "text")!;
    expect(targetTitle.text).toBe("Continue");

    const connector = result.elements.find((el) => el.id === "branch-1-arrow")!;
    expect(connector.startBinding?.elementId).toBe("d1");
    expect(connector.endBinding?.elementId).toBe("branch-1-target");

    const label = result.elements.find((el) => el.containerId === "branch-1-arrow" && el.type === "text")!;
    expect(label.text).toBe("Yes");
  });

  it("wires every reciprocal reference — source, target, and connector-label", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    const decisionEl = result.elements.find((el) => el.id === "d1")!;
    const targetEl = result.elements.find((el) => el.id === "branch-1-target")!;
    const connectorEl = result.elements.find((el) => el.id === "branch-1-arrow")!;
    expect(decisionEl.boundElements?.some((b) => b.id === "branch-1-arrow" && b.type === "arrow")).toBe(true);
    expect(targetEl.boundElements?.some((b) => b.id === "branch-1-arrow" && b.type === "arrow")).toBe(true);
    expect(connectorEl.boundElements?.some((b) => b.type === "text")).toBe(true);
  });

  it("produces a fully structurally valid scene (passes validateScene)", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    const validation = validateScene(result.elements);
    expect(validation, JSON.stringify(validation)).toMatchObject({ valid: true });
  });

  it("Yes and No branches together produce two independent, non-conflicting branches in one combined call", () => {
    let elements: TemplateElementInput[] = baseScene();
    const yesResult = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-yes",
      targetText: "Continue",
    });
    elements = yesResult.elements;
    const noResult = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "no",
      labelText: "No",
      lane: "secondary",
      orientation: "horizontal",
      idPrefix: "branch-no",
      targetText: "Alternative path",
    });
    elements = noResult.elements;

    const validation = validateScene(elements);
    expect(validation, JSON.stringify(validation)).toMatchObject({ valid: true });
    expect(elements.find((el) => el.id === "branch-yes-target")).toBeTruthy();
    expect(elements.find((el) => el.id === "branch-no-target")).toBeTruthy();
    const yesTarget = elements.find((el) => el.id === "branch-yes-target")!;
    const noTarget = elements.find((el) => el.id === "branch-no-target")!;
    // The two targets must not overlap each other.
    const overlap =
      yesTarget.x < noTarget.x + (noTarget.width ?? 0) &&
      noTarget.x < yesTarget.x + (yesTarget.width ?? 0) &&
      yesTarget.y < noTarget.y + (noTarget.height ?? 0) &&
      noTarget.y < yesTarget.y + (yesTarget.height ?? 0);
    expect(overlap).toBe(false);
  });

  it("supports Turkish and Unicode custom labels and target text", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "custom",
      labelText: "müşteri yanıtı",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-custom",
      targetText: "Manuel inceleme gerekli — ışık kontrolü",
    });
    expect(result.error).toBeNull();
    const label = result.elements.find((el) => el.containerId === "branch-custom-arrow" && el.type === "text")!;
    expect(label.text).toBe("müşteri yanıtı");
    const title = result.elements.find((el) => el.containerId === "branch-custom-target" && el.type === "text")!;
    expect(title.text).toBe("Manuel inceleme gerekli — ışık kontrolü");
  });

  it("rejects empty label text and commits nothing", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "custom",
      labelText: "   ",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-custom",
      targetText: "Continue",
    });
    expect(result.error).toBe("empty-label");
    expect(result.changedCount).toBe(0);
    expect(result.elements).toEqual(elements);
  });

  it("trims outer whitespace but preserves internal whitespace in the label", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "custom",
      labelText: "  Requires approval  ",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-custom",
      targetText: "Continue",
    });
    const label = result.elements.find((el) => el.containerId === "branch-custom-arrow" && el.type === "text")!;
    expect(label.text).toBe("Requires approval");
  });

  it("rejects a non-decision-node source and commits nothing", () => {
    const [card] = createCard({ id: "p1", x: 0, y: 0, width: 200, height: 80, title: "Process", colorFamily: "blue" });
    const elements = [card];
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "p1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    expect(result.error).toBe("not-decision-node");
    expect(result.changedCount).toBe(0);
    expect(result.elements).toEqual(elements);
  });

  it("rejects an unknown decision node id and commits nothing", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "does-not-exist",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    expect(result.error).toBe("not-decision-node");
    expect(result.changedCount).toBe(0);
  });

  it("does not mutate the input elements array or its objects", () => {
    const elements = baseScene();
    const originalDecision = elements[0];
    const originalBoundElements = originalDecision.boundElements;
    createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "horizontal",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    expect(elements[0].boundElements).toBe(originalBoundElements);
  });

  it("vertical orientation places the target below the decision node", () => {
    const elements = baseScene();
    const result = createDecisionBranch({
      elements,
      decisionNodeId: "d1",
      kind: "yes",
      labelText: "Yes",
      lane: "primary",
      orientation: "vertical",
      idPrefix: "branch-1",
      targetText: "Continue",
    });
    const decision = elements[0];
    const target = result.elements.find((el) => el.id === "branch-1-target")!;
    expect(target.y).toBeGreaterThan(decision.y);
  });
});

describe("defaultTargetText / defaultLabelText", () => {
  it("returns the exact required default strings", () => {
    expect(defaultTargetText("yes")).toBe("Continue");
    expect(defaultTargetText("no")).toBe("Alternative path");
    expect(defaultLabelText("yes")).toBe("Yes");
    expect(defaultLabelText("no")).toBe("No");
  });
});
