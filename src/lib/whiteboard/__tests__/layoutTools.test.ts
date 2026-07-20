import { describe, expect, it } from "vitest";
import {
  alignBottom,
  alignHorizontalCenters,
  alignLeft,
  alignRight,
  alignTop,
  alignVerticalCenters,
  arrangeGrid,
  distributeHorizontally,
  distributeVertically,
  layoutDiagram,
  matchHeight,
  matchWidth,
  reattachConnectors,
  stackHorizontally,
  stackVertically,
  tidySelection,
  type LayoutElement,
} from "../layoutTools";

function rect(id: string, x: number, y: number, width: number, height: number): LayoutElement {
  return { id, type: "rectangle", x, y, width, height };
}

function arrow(id: string, fromId: string, toId: string): LayoutElement {
  return {
    id,
    type: "arrow",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    points: [
      [0, 0],
      [1, 1],
    ],
    startBinding: { elementId: fromId, focus: 0, gap: 4 },
    endBinding: { elementId: toId, focus: 0, gap: 4 },
  };
}

const idsOf = (...ids: string[]) => new Set(ids);

describe("align", () => {
  it("alignLeft moves every target to the leftmost x", () => {
    const els = [rect("a", 0, 0, 50, 50), rect("b", 100, 20, 50, 50)];
    const result = alignLeft(els, idsOf("a", "b"));
    expect(result.find((e) => e.id === "a")?.x).toBe(0);
    expect(result.find((e) => e.id === "b")?.x).toBe(0);
    // y untouched
    expect(result.find((e) => e.id === "b")?.y).toBe(20);
  });

  it("alignRight moves every target's right edge to the rightmost", () => {
    const els = [rect("a", 0, 0, 50, 50), rect("b", 100, 0, 20, 50)];
    const result = alignRight(els, idsOf("a", "b"));
    expect((result.find((e) => e.id === "a")?.x ?? 0) + 50).toBe(120);
    expect((result.find((e) => e.id === "b")?.x ?? 0) + 20).toBe(120);
  });

  it("alignHorizontalCenters centers all targets on the same x", () => {
    const els = [rect("a", 0, 0, 40, 40), rect("b", 200, 0, 20, 20)];
    const result = alignHorizontalCenters(els, idsOf("a", "b"));
    const centerA = (result.find((e) => e.id === "a")?.x ?? 0) + 20;
    const centerB = (result.find((e) => e.id === "b")?.x ?? 0) + 10;
    expect(centerA).toBeCloseTo(centerB, 5);
  });

  it("alignTop/alignBottom/alignVerticalCenters mirror the horizontal versions on y", () => {
    const els = [rect("a", 0, 0, 50, 50), rect("b", 0, 100, 50, 20)];
    expect(alignTop(els, idsOf("a", "b")).find((e) => e.id === "b")?.y).toBe(0);
    expect((alignBottom(els, idsOf("a", "b")).find((e) => e.id === "a")?.y ?? 0) + 50).toBe(120);
    const centered = alignVerticalCenters(els, idsOf("a", "b"));
    const centerA = (centered.find((e) => e.id === "a")?.y ?? 0) + 25;
    const centerB = (centered.find((e) => e.id === "b")?.y ?? 0) + 10;
    expect(centerA).toBeCloseTo(centerB, 5);
  });

  it("does nothing with fewer than 2 targets", () => {
    const els = [rect("a", 0, 0, 50, 50)];
    expect(alignLeft(els, idsOf("a"))).toBe(els);
  });

  it("never touches an unselected element", () => {
    const els = [rect("a", 0, 0, 50, 50), rect("b", 100, 0, 50, 50), rect("c", 999, 999, 10, 10)];
    const result = alignLeft(els, idsOf("a", "b"));
    expect(result.find((e) => e.id === "c")).toEqual(rect("c", 999, 999, 10, 10));
  });

  it("skips a locked element entirely", () => {
    const els = [rect("a", 0, 0, 50, 50), { ...rect("b", 100, 0, 50, 50), locked: true }];
    const result = alignLeft(els, idsOf("a", "b"));
    expect(result.find((e) => e.id === "b")?.x).toBe(100); // untouched
  });
});

describe("distribute", () => {
  it("distributeHorizontally creates equal gaps between 3+ elements", () => {
    const els = [rect("a", 0, 0, 20, 20), rect("b", 40, 0, 20, 20), rect("c", 300, 0, 20, 20)];
    const result = distributeHorizontally(els, idsOf("a", "b", "c"));
    const [ax, bx, cx] = ["a", "b", "c"].map((id) => result.find((e) => e.id === id)?.x ?? 0);
    const gap1 = bx - (ax + 20);
    const gap2 = cx - (bx + 20);
    expect(gap1).toBeCloseTo(gap2, 5);
  });

  it("does nothing with fewer than 3 targets", () => {
    const els = [rect("a", 0, 0, 20, 20), rect("b", 40, 0, 20, 20)];
    expect(distributeHorizontally(els, idsOf("a", "b"))).toBe(els);
  });

  it("distributeVertically creates equal gaps", () => {
    const els = [rect("a", 0, 0, 20, 20), rect("b", 0, 40, 20, 20), rect("c", 0, 300, 20, 20)];
    const result = distributeVertically(els, idsOf("a", "b", "c"));
    const [ay, by, cy] = ["a", "b", "c"].map((id) => result.find((e) => e.id === id)?.y ?? 0);
    expect(by - (ay + 20)).toBeCloseTo(cy - (by + 20), 5);
  });
});

describe("match size", () => {
  it("matchWidth sets every target to the widest width, leaves height alone", () => {
    const els = [rect("a", 0, 0, 50, 30), rect("b", 0, 0, 120, 40)];
    const result = matchWidth(els, idsOf("a", "b"));
    expect(result.find((e) => e.id === "a")?.width).toBe(120);
    expect(result.find((e) => e.id === "a")?.height).toBe(30);
  });

  it("matchHeight sets every target to the tallest height", () => {
    const els = [rect("a", 0, 0, 50, 30), rect("b", 0, 0, 50, 90)];
    const result = matchHeight(els, idsOf("a", "b"));
    expect(result.find((e) => e.id === "a")?.height).toBe(90);
  });
});

describe("stack", () => {
  it("stackHorizontally lines elements up left-to-right with a fixed gap and shared top", () => {
    const els = [rect("a", 0, 50, 40, 40), rect("b", 200, 0, 40, 40)];
    const result = stackHorizontally(els, idsOf("a", "b"), 10);
    const a = result.find((e) => e.id === "a")!;
    const b = result.find((e) => e.id === "b")!;
    expect(a.y).toBe(b.y);
    expect(b.x).toBe(a.x + 40 + 10);
  });

  it("stackVertically lines elements up top-to-bottom with a shared left edge", () => {
    const els = [rect("a", 50, 0, 40, 40), rect("b", 0, 200, 40, 40)];
    const result = stackVertically(els, idsOf("a", "b"), 10);
    const a = result.find((e) => e.id === "a")!;
    const b = result.find((e) => e.id === "b")!;
    expect(a.x).toBe(b.x);
    expect(b.y).toBe(a.y + 40 + 10);
  });
});

describe("arrangeGrid / tidySelection", () => {
  it("arrangeGrid places elements in reading order across the given column count", () => {
    const els = [rect("a", 0, 0, 40, 40), rect("b", 100, 0, 40, 40), rect("c", 0, 100, 40, 40)];
    const result = arrangeGrid(els, idsOf("a", "b", "c"), 2, 10);
    const a = result.find((e) => e.id === "a")!;
    const b = result.find((e) => e.id === "b")!;
    const c = result.find((e) => e.id === "c")!;
    expect(a.y).toBe(b.y); // same row
    expect(b.x).toBeGreaterThan(a.x);
    expect(c.y).toBeGreaterThan(a.y); // wrapped to next row
  });

  it("tidySelection arranges a roughly-square grid and preserves reading order", () => {
    const els = [rect("a", 0, 0, 30, 30), rect("b", 5, 5, 30, 30), rect("c", 10, 200, 30, 30), rect("d", 300, 200, 30, 30)];
    const result = tidySelection(els, idsOf("a", "b", "c", "d"));
    expect(result.length).toBe(4);
    // no overlap: every pair's boxes are disjoint
    for (let i = 0; i < result.length; i += 1) {
      for (let j = i + 1; j < result.length; j += 1) {
        const A = result[i];
        const B = result[j];
        const overlapX = A.x < B.x + (B.width ?? 0) && B.x < A.x + (A.width ?? 0);
        const overlapY = A.y < B.y + (B.height ?? 0) && B.y < A.y + (A.height ?? 0);
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });
});

describe("reattachConnectors", () => {
  it("keeps an arrow's endpoints on its bound shapes' edges after they move", () => {
    const a = rect("a", 0, 0, 100, 100);
    const b = rect("b", 500, 0, 100, 100);
    const link = arrow("arr", "a", "b");
    const moved = [{ ...a, x: 1000, y: 1000 }, b, link];
    const result = reattachConnectors(moved);
    const resultArrow = result.find((e) => e.id === "arr")!;
    // start point should now be near shape a's new position, not its old one
    expect(resultArrow.x).toBeGreaterThan(900);
  });

  it("leaves an unbound arrow (no startBinding/endBinding) untouched", () => {
    const freeArrow: LayoutElement = { id: "f", type: "arrow", x: 5, y: 5, points: [[0, 0], [10, 10]] };
    const result = reattachConnectors([freeArrow]);
    expect(result[0]).toBe(freeArrow);
  });

  it("leaves a non-arrow element untouched", () => {
    const r = rect("a", 0, 0, 10, 10);
    expect(reattachConnectors([r])[0]).toBe(r);
  });

  it("recenters a bound connector label on the arrow's new midpoint after a shape moves", () => {
    const a = rect("a", 0, 0, 100, 100);
    const b = rect("b", 500, 0, 100, 100);
    const link = arrow("arr", "a", "b");
    const label: LayoutElement = {
      id: "arr-label",
      type: "text",
      x: 100,
      y: 25,
      width: 40,
      height: 20,
      containerId: "arr",
    };
    const moved = [{ ...a, x: 1000, y: 1000 }, b, link, label];
    const result = reattachConnectors(moved);
    const resultLabel = result.find((e) => e.id === "arr-label")!;
    expect(resultLabel.x).not.toBe(100);
    expect(resultLabel.y).not.toBe(25);

    const resultArrow = result.find((e) => e.id === "arr")!;
    const arrowStart = { x: resultArrow.x, y: resultArrow.y };
    const arrowEnd = { x: resultArrow.x + resultArrow.points![1][0], y: resultArrow.y + resultArrow.points![1][1] };
    const expectedMidX = (arrowStart.x + arrowEnd.x) / 2;
    const expectedMidY = (arrowStart.y + arrowEnd.y) / 2;
    expect(resultLabel.x! + resultLabel.width! / 2).toBeCloseTo(expectedMidX, 5);
    expect(resultLabel.y! + resultLabel.height! / 2).toBeCloseTo(expectedMidY, 5);
  });

  it("positions a bound label at the arrow's real midpoint even when nothing moved (reattachConnectors always recomputes bound-arrow geometry deterministically, same as it already does for arrows)", () => {
    const a = rect("a", 0, 0, 100, 100);
    const b = rect("b", 500, 0, 100, 100);
    const link = arrow("arr", "a", "b");
    const label: LayoutElement = { id: "arr-label", type: "text", x: 100, y: 25, width: 40, height: 20, containerId: "arr" };
    const result = reattachConnectors([a, b, link, label]);
    const resultArrow = result.find((e) => e.id === "arr")!;
    const resultLabel = result.find((e) => e.id === "arr-label")!;
    const arrowMidX = resultArrow.x + resultArrow.points![1][0] / 2;
    const arrowMidY = resultArrow.y + resultArrow.points![1][1] / 2;
    expect(resultLabel.x! + resultLabel.width! / 2).toBeCloseTo(arrowMidX, 5);
    expect(resultLabel.y! + resultLabel.height! / 2).toBeCloseTo(arrowMidY, 5);
  });

  it("leaves an unrelated bound text (e.g. a card title) untouched", () => {
    const card = rect("card", 0, 0, 100, 100);
    const title: LayoutElement = { id: "card-title", type: "text", x: 10, y: 10, width: 80, height: 20, containerId: "card" };
    const result = reattachConnectors([card, title]);
    expect(result.find((e) => e.id === "card-title")).toBe(title);
  });
});

describe("layoutDiagram", () => {
  it("lays out a simple 3-node chain into layers in flow order", () => {
    const a = rect("a", 0, 0, 60, 40);
    const b = rect("b", 0, 0, 60, 40);
    const c = rect("c", 0, 0, 60, 40);
    const ab = arrow("ab", "a", "b");
    const bc = arrow("bc", "b", "c");
    const result = layoutDiagram([a, b, c, ab, bc], idsOf("a", "b", "c", "ab", "bc"), "vertical");
    expect(result.applied).toBe(true);
    const A = result.elements.find((e) => e.id === "a")!;
    const B = result.elements.find((e) => e.id === "b")!;
    const C = result.elements.find((e) => e.id === "c")!;
    expect(A.y).toBeLessThan(B.y);
    expect(B.y).toBeLessThan(C.y);
  });

  it("horizontal direction lays layers out left-to-right instead of top-to-bottom", () => {
    const a = rect("a", 0, 0, 60, 40);
    const b = rect("b", 0, 0, 60, 40);
    const ab = arrow("ab", "a", "b");
    const result = layoutDiagram([a, b, ab], idsOf("a", "b", "ab"), "horizontal");
    const A = result.elements.find((e) => e.id === "a")!;
    const B = result.elements.find((e) => e.id === "b")!;
    expect(A.x).toBeLessThan(B.x);
  });

  it("refuses (with a limitation) a selection containing a cycle", () => {
    const a = rect("a", 0, 0, 60, 40);
    const b = rect("b", 0, 0, 60, 40);
    const ab = arrow("ab", "a", "b");
    const ba = arrow("ba", "b", "a");
    const result = layoutDiagram([a, b, ab, ba], idsOf("a", "b", "ab", "ba"), "vertical");
    expect(result.applied).toBe(false);
    expect(result.limitation).toBeTruthy();
    expect(result.elements).toEqual([a, b, ab, ba]);
  });

  it("refuses a selection with a connector not bound at both ends", () => {
    const a = rect("a", 0, 0, 60, 40);
    const b = rect("b", 0, 0, 60, 40);
    const freeArrow: LayoutElement = { id: "f", type: "arrow", x: 0, y: 0, points: [[0, 0], [10, 10]] };
    const result = layoutDiagram([a, b, freeArrow], idsOf("a", "b", "f"), "vertical");
    expect(result.applied).toBe(false);
  });

  it("refuses with fewer than 2 selected shapes", () => {
    const a = rect("a", 0, 0, 60, 40);
    const result = layoutDiagram([a], idsOf("a"), "vertical");
    expect(result.applied).toBe(false);
  });

  it("a valid diagram layout keeps connectors attached to their (moved) shapes", () => {
    const a = rect("a", 0, 0, 60, 40);
    const b = rect("b", 0, 0, 60, 40);
    const ab = arrow("ab", "a", "b");
    const result = layoutDiagram([a, b, ab], idsOf("a", "b", "ab"), "vertical");
    const A = result.elements.find((e) => e.id === "a")!;
    const B = result.elements.find((e) => e.id === "b")!;
    const arrowEl = result.elements.find((e) => e.id === "ab")!;
    // the arrow's start should be near A's new box, not the origin (0,0) shared by all inputs
    expect(Math.abs(arrowEl.x - (A.x + 30))).toBeLessThan(40);
    expect(B.y).toBeGreaterThan(A.y);
  });
});
