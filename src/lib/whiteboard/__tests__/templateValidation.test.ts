import { describe, expect, it } from "vitest";
import {
  findDuplicateBoundElementReferences,
  findDuplicateContainerLabels,
  findDuplicateIds,
  findEmptyTextLabels,
  findInvalidBindings,
  findInvalidDimensions,
  findLabelsOnInvalidContainerType,
  findOrphanConnectors,
  findOutOfBoundsElements,
  findOverlappingPrimaryShapes,
  findSelfBoundConnectors,
  validateScene,
} from "../templateValidation";
import type { TemplateElementInput } from "../templateComponents";

function rect(id: string, x: number, y: number, width = 100, height = 100): TemplateElementInput {
  return { type: "rectangle", id, x, y, width, height };
}

describe("findDuplicateIds", () => {
  it("returns an empty array when every id is unique", () => {
    expect(findDuplicateIds([rect("a", 0, 0), rect("b", 0, 0)])).toEqual([]);
  });

  it("finds a real duplicate id", () => {
    expect(findDuplicateIds([rect("a", 0, 0), rect("a", 200, 0)])).toEqual(["a"]);
  });
});

describe("findInvalidBindings", () => {
  it("passes for a well-formed containerId reference", () => {
    const shape = rect("s1", 0, 0);
    const text: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "hi", containerId: "s1" };
    expect(findInvalidBindings([shape, text])).toEqual([]);
  });

  it("finds a containerId pointing at nothing", () => {
    const text: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "hi", containerId: "missing" };
    expect(findInvalidBindings([text])).toHaveLength(1);
  });

  it("finds a startBinding/endBinding pointing at nothing", () => {
    const arrow: TemplateElementInput = {
      type: "arrow",
      id: "a1",
      x: 0,
      y: 0,
      startBinding: { elementId: "missing-start", focus: 0, gap: 4 },
      endBinding: { elementId: "missing-end", focus: 0, gap: 4 },
    };
    const problems = findInvalidBindings([arrow]);
    expect(problems).toHaveLength(2);
  });

  it("finds a boundElements entry pointing at nothing", () => {
    const shape = rect("s1", 0, 0);
    shape.boundElements = [{ id: "missing-text", type: "text" }];
    expect(findInvalidBindings([shape])).toHaveLength(1);
  });
});

describe("findOrphanConnectors", () => {
  it("passes for a real reciprocal binding", () => {
    const from = rect("from", 0, 0);
    const to = rect("to", 200, 0);
    const arrow: TemplateElementInput = {
      type: "arrow",
      id: "a1",
      x: 100,
      y: 0,
      startBinding: { elementId: "from", focus: 0, gap: 4 },
      endBinding: { elementId: "to", focus: 0, gap: 4 },
    };
    from.boundElements = [{ id: "a1", type: "arrow" }];
    to.boundElements = [{ id: "a1", type: "arrow" }];
    expect(findOrphanConnectors([from, to, arrow])).toEqual([]);
  });

  it("finds an arrow bound to a shape that doesn't reference it back", () => {
    const from = rect("from", 0, 0);
    const to = rect("to", 200, 0);
    const arrow: TemplateElementInput = {
      type: "arrow",
      id: "a1",
      x: 100,
      y: 0,
      startBinding: { elementId: "from", focus: 0, gap: 4 },
      endBinding: { elementId: "to", focus: 0, gap: 4 },
    };
    // Deliberately never set from/to's boundElements.
    expect(findOrphanConnectors([from, to, arrow])).toHaveLength(2);
  });
});

describe("findSelfBoundConnectors", () => {
  it("passes for an arrow bound to two different shapes", () => {
    const from = rect("from", 0, 0);
    const to = rect("to", 200, 0);
    const arrow: TemplateElementInput = {
      type: "arrow",
      id: "a1",
      x: 100,
      y: 0,
      startBinding: { elementId: "from", focus: 0, gap: 4 },
      endBinding: { elementId: "to", focus: 0, gap: 4 },
    };
    expect(findSelfBoundConnectors([from, to, arrow])).toEqual([]);
  });

  it("finds an arrow whose start and end bind the same element", () => {
    const shape = rect("shape", 0, 0);
    const arrow: TemplateElementInput = {
      type: "arrow",
      id: "a1",
      x: 100,
      y: 0,
      startBinding: { elementId: "shape", focus: 0, gap: 4 },
      endBinding: { elementId: "shape", focus: 0, gap: 4 },
    };
    expect(findSelfBoundConnectors([shape, arrow])).toEqual(["a1"]);
  });
});

describe("findDuplicateBoundElementReferences", () => {
  it("passes when boundElements lists each connector once", () => {
    const shape = rect("shape", 0, 0);
    shape.boundElements = [{ id: "a1", type: "arrow" }, { id: "a2", type: "arrow" }];
    expect(findDuplicateBoundElementReferences([shape])).toEqual([]);
  });

  it("finds the same connector id listed twice on one shape", () => {
    const shape = rect("shape", 0, 0);
    shape.boundElements = [{ id: "a1", type: "arrow" }, { id: "a1", type: "arrow" }];
    expect(findDuplicateBoundElementReferences([shape])).toHaveLength(1);
  });
});

describe("findLabelsOnInvalidContainerType", () => {
  it("passes for a label bound to a rectangle, an arrow, a diamond, or an ellipse", () => {
    const rectangle = rect("r", 0, 0);
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0 };
    const rectLabel: TemplateElementInput = { type: "text", id: "rl", x: 0, y: 0, text: "hi", containerId: "r" };
    const arrowLabel: TemplateElementInput = { type: "text", id: "al", x: 0, y: 0, text: "hi", containerId: "a" };
    expect(findLabelsOnInvalidContainerType([rectangle, arrow, rectLabel, arrowLabel])).toEqual([]);
  });

  it("finds a text element bound to another text element", () => {
    const textA: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "hi" };
    const textB: TemplateElementInput = { type: "text", id: "t2", x: 0, y: 0, text: "bad", containerId: "t1" };
    expect(findLabelsOnInvalidContainerType([textA, textB])).toHaveLength(1);
  });

  it("ignores a deleted label", () => {
    const textA: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "hi" };
    const textB: TemplateElementInput = { type: "text", id: "t2", x: 0, y: 0, text: "bad", containerId: "t1", isDeleted: true };
    expect(findLabelsOnInvalidContainerType([textA, textB])).toEqual([]);
  });
});

describe("findDuplicateContainerLabels", () => {
  it("passes when a connector has at most one live label", () => {
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0 };
    const label: TemplateElementInput = { type: "text", id: "l1", x: 0, y: 0, text: "hi", containerId: "a" };
    expect(findDuplicateContainerLabels([arrow, label])).toEqual([]);
  });

  it("finds two live text elements both claiming the same containerId", () => {
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0 };
    const label1: TemplateElementInput = { type: "text", id: "l1", x: 0, y: 0, text: "hi", containerId: "a" };
    const label2: TemplateElementInput = { type: "text", id: "l2", x: 0, y: 0, text: "dup", containerId: "a" };
    expect(findDuplicateContainerLabels([arrow, label1, label2])).toEqual(["a"]);
  });

  it("does not count a soft-deleted label against a new live one", () => {
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0 };
    const oldLabel: TemplateElementInput = { type: "text", id: "l1", x: 0, y: 0, text: "old", containerId: "a", isDeleted: true };
    const newLabel: TemplateElementInput = { type: "text", id: "l2", x: 0, y: 0, text: "new", containerId: "a" };
    expect(findDuplicateContainerLabels([arrow, oldLabel, newLabel])).toEqual([]);
  });
});

describe("findInvalidBindings / findOrphanConnectors — deleted-element awareness (Phase 8.2)", () => {
  it("does not flag a live label whose arrow was soft-deleted as merely 'missing' twice over — it IS a real problem, but reported once via invalidBindings", () => {
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0, isDeleted: true };
    const label: TemplateElementInput = { type: "text", id: "l1", x: 0, y: 0, text: "hi", containerId: "a" };
    expect(findInvalidBindings([arrow, label])).toEqual([`l1: containerId "a" does not exist`]);
  });

  it("does not flag a deleted arrow for no longer being referenced back by its (now also deleted) label", () => {
    const arrow: TemplateElementInput = { type: "arrow", id: "a", x: 0, y: 0, isDeleted: true, boundElements: [{ id: "l1", type: "text" }] };
    const label: TemplateElementInput = { type: "text", id: "l1", x: 0, y: 0, text: "hi", containerId: "a", isDeleted: true };
    expect(findOrphanConnectors([arrow, label])).toEqual([]);
    expect(findInvalidBindings([arrow, label])).toEqual([]);
  });
});

describe("findEmptyTextLabels", () => {
  it("finds a text element with no text", () => {
    const el: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "" };
    expect(findEmptyTextLabels([el])).toEqual(["t1"]);
  });

  it("finds a text element with only whitespace", () => {
    const el: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "   " };
    expect(findEmptyTextLabels([el])).toEqual(["t1"]);
  });

  it("passes for real text", () => {
    const el: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "Real label" };
    expect(findEmptyTextLabels([el])).toEqual([]);
  });
});

describe("findInvalidDimensions", () => {
  it("finds a shape with zero width", () => {
    expect(findInvalidDimensions([rect("s1", 0, 0, 0, 100)])).toEqual(["s1"]);
  });

  it("finds a shape with negative height", () => {
    expect(findInvalidDimensions([rect("s1", 0, 0, 100, -10)])).toEqual(["s1"]);
  });

  it("does not flag text/arrow elements (which legitimately have no width/height)", () => {
    const text: TemplateElementInput = { type: "text", id: "t1", x: 0, y: 0, text: "hi" };
    const arrow: TemplateElementInput = { type: "arrow", id: "a1", x: 0, y: 0, points: [[0, 0], [10, 10]] };
    expect(findInvalidDimensions([text, arrow])).toEqual([]);
  });
});

describe("findOutOfBoundsElements", () => {
  it("passes for an element within default bounds", () => {
    expect(findOutOfBoundsElements([rect("s1", 100, 100)])).toEqual([]);
  });

  it("finds an element far outside default bounds", () => {
    expect(findOutOfBoundsElements([rect("s1", 100000, 100000)])).toEqual(["s1"]);
  });

  it("respects a custom bounds limit", () => {
    const el = rect("s1", 500, 500, 50, 50);
    expect(findOutOfBoundsElements([el], { minX: 0, minY: 0, maxX: 400, maxY: 400 })).toEqual(["s1"]);
  });
});

describe("findOverlappingPrimaryShapes", () => {
  it("does not flag two clearly separate shapes", () => {
    expect(findOverlappingPrimaryShapes([rect("a", 0, 0), rect("b", 500, 500)])).toEqual([]);
  });

  it("does not flag a small badge partially overlapping a larger card's corner", () => {
    const card = rect("card", 0, 0, 300, 150);
    const badge = rect("badge", -10, -10, 30, 30);
    expect(findOverlappingPrimaryShapes([card, badge])).toEqual([]);
  });

  it("flags two near-identical, near-fully-overlapping shapes", () => {
    const a = rect("a", 100, 100, 200, 100);
    const b = rect("b", 105, 105, 200, 100);
    expect(findOverlappingPrimaryShapes([a, b])).toEqual([["a", "b"]]);
  });
});

describe("validateScene", () => {
  it("reports valid: true for a clean scene", () => {
    const result = validateScene([rect("a", 0, 0), rect("b", 300, 0)]);
    expect(result.valid).toBe(true);
  });

  it("reports valid: false and the specific failing category when something is wrong", () => {
    const result = validateScene([rect("a", 0, 0, 0, 0)]);
    expect(result.valid).toBe(false);
    expect(result.invalidDimensions).toEqual(["a"]);
  });
});
