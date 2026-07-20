import { describe, expect, it } from "vitest";
import {
  alignCenters,
  bindConnector,
  createBadge,
  createCanvasFrame,
  createCard,
  createColumn,
  createConnector,
  createDecisionNode,
  createFooterHint,
  createGridLayout,
  createLegend,
  createMatrix,
  createPersonaCard,
  createProcessStep,
  createSectionHeader,
  createSticky,
  createSwimlane,
  createTimeline,
  createTitleBlock,
  distributeHorizontally,
  distributeVertically,
} from "../templateComponents";
import { validateScene } from "../templateValidation";

describe("createTitleBlock", () => {
  it("returns a title and subtitle text element", () => {
    const elements = createTitleBlock("t1", 60, 20, "My Template", "A short usage hint");
    expect(elements).toHaveLength(2);
    expect(elements[0].type).toBe("text");
    expect(elements[0].text).toBe("My Template");
    expect(elements[1].text).toBe("A short usage hint");
  });

  it("omits the subtitle element when none is given", () => {
    const elements = createTitleBlock("t1", 60, 20, "My Template");
    expect(elements).toHaveLength(1);
  });
});

describe("createCard", () => {
  it("binds the title to the card container", () => {
    const [shape, text] = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 100, title: "Card title" });
    expect(shape.boundElements).toEqual([{ id: "c1-label", type: "text" }]);
    expect(text.containerId).toBe("c1");
    expect(text.text).toBe("Card title");
  });

  it("produces a separate body text element when body is given", () => {
    const elements = createCard({ id: "c1", x: 0, y: 0, width: 200, height: 120, title: "Title", body: "Body text" });
    expect(elements).toHaveLength(3);
    expect(elements.slice(1).map((e) => e.text)).toEqual(["Title", "Body text"]);
  });

  it("passes real structural validation", () => {
    const elements = createCard({ id: "c1", x: 100, y: 100, width: 200, height: 100, title: "Task card" });
    expect(validateScene(elements).valid).toBe(true);
  });
});

describe("createSticky / createBadge", () => {
  it("createSticky binds its text and validates", () => {
    const elements = createSticky("s1", 0, 0, "Went well");
    expect(elements[0].boundElements).toEqual([{ id: "s1-label", type: "text" }]);
    expect(validateScene(elements).valid).toBe(true);
  });

  it("createBadge widens with longer text and validates", () => {
    const short = createBadge("b1", 0, 0, "Hi");
    const long = createBadge("b2", 200, 0, "A much longer badge label");
    expect((long[0].width ?? 0)).toBeGreaterThan(short[0].width ?? 0);
    expect(validateScene([...short, ...long]).valid).toBe(true);
  });
});

describe("createColumn", () => {
  it("returns a usable content area inset from the column bounds", () => {
    const { elements, contentArea } = createColumn({ id: "col1", x: 0, y: 0, width: 300, height: 480, title: "To Do" });
    expect(contentArea.x).toBeGreaterThan(0);
    expect(contentArea.y).toBeGreaterThan(0);
    expect(contentArea.width).toBeLessThan(300);
    expect(validateScene(elements).valid).toBe(true);
  });
});

describe("createSwimlane", () => {
  it("returns a lane content area to the right of the label", () => {
    const { elements, contentArea } = createSwimlane({ id: "lane1", x: 0, y: 0, width: 900, height: 140, title: "Engineering" });
    expect(contentArea.x).toBeGreaterThan(160);
    expect(validateScene(elements).valid).toBe(true);
  });
});

describe("createMatrix", () => {
  it("produces four equally-sized quadrants with bound titles", () => {
    const elements = createMatrix({
      id: "m1",
      x: 0,
      y: 0,
      size: 600,
      quadrants: [
        { title: "Strengths", colorFamily: "green" },
        { title: "Weaknesses", colorFamily: "red" },
        { title: "Opportunities", colorFamily: "blue" },
        { title: "Threats", colorFamily: "yellow" },
      ],
    });
    const quadShapes = elements.filter((e) => e.type === "rectangle");
    expect(quadShapes).toHaveLength(4);
    const widths = new Set(quadShapes.map((s) => s.width));
    const heights = new Set(quadShapes.map((s) => s.height));
    expect(widths.size).toBe(1);
    expect(heights.size).toBe(1);
    expect(validateScene(elements).valid).toBe(true);
  });

  it("includes axis labels when provided", () => {
    const elements = createMatrix({
      id: "m1",
      x: 0,
      y: 0,
      size: 400,
      quadrants: [
        { title: "A", colorFamily: "green" },
        { title: "B", colorFamily: "red" },
        { title: "C", colorFamily: "blue" },
        { title: "D", colorFamily: "yellow" },
      ],
      xAxisLabel: "Urgency",
      yAxisLabel: "Importance",
    });
    expect(elements.some((e) => e.text === "Urgency")).toBe(true);
    expect(elements.some((e) => e.text === "Importance")).toBe(true);
  });
});

describe("createTimeline", () => {
  it("places one marker per milestone, evenly spaced", () => {
    const elements = createTimeline({
      id: "tl1",
      x: 0,
      y: 200,
      width: 900,
      milestones: [{ label: "Kickoff" }, { label: "Launch" }, { label: "Review" }],
    });
    const markers = elements.filter((e) => e.type === "ellipse");
    expect(markers).toHaveLength(3);
    expect(markers[0].x).toBeLessThan(markers[1].x!);
    expect(markers[1].x).toBeLessThan(markers[2].x!);
    expect(validateScene(elements).valid).toBe(true);
  });

  it("includes a date caption only for milestones that have one", () => {
    const elements = createTimeline({
      id: "tl1",
      x: 0,
      y: 200,
      width: 400,
      milestones: [{ label: "Kickoff", date: "Jan 1" }, { label: "Launch" }],
    });
    expect(elements.some((e) => e.text === "Jan 1")).toBe(true);
  });
});

describe("createPersonaCard", () => {
  it("produces a photo placeholder, name, and role", () => {
    const elements = createPersonaCard({ id: "p1", x: 0, y: 0, name: "Alex Rivera", role: "Product Manager" });
    expect(elements.some((e) => e.type === "ellipse")).toBe(true);
    expect(elements.some((e) => e.text === "Alex Rivera")).toBe(true);
    expect(elements.some((e) => e.text === "Product Manager")).toBe(true);
    expect(validateScene(elements).valid).toBe(true);
  });
});

describe("createProcessStep", () => {
  it("produces a numbered badge bound to a small circle and a labeled node", () => {
    const elements = createProcessStep({ id: "step1", x: 100, y: 100, width: 200, height: 80, stepNumber: 2, title: "Review" });
    expect(elements.some((e) => e.text === "2")).toBe(true);
    expect(elements.some((e) => e.text === "Review")).toBe(true);
    expect(validateScene(elements).valid).toBe(true);
  });
});

describe("createDecisionNode", () => {
  it("produces a diamond with a bound label", () => {
    const [shape, text] = createDecisionNode("d1", 0, 0, 200, 100, "Ready?");
    expect(shape.type).toBe("diamond");
    expect(text.containerId).toBe("d1");
    expect(validateScene([shape, text]).valid).toBe(true);
  });
});

describe("createConnector / bindConnector", () => {
  it("creates a plain point-to-point arrow", () => {
    const [arrow] = createConnector("a1", [0, 0], [100, 50]);
    expect(arrow.type).toBe("arrow");
    expect(arrow.points).toEqual([
      [0, 0],
      [100, 50],
    ]);
  });

  it("includes a midpoint label when given", () => {
    const elements = createConnector("a1", [0, 0], [100, 0], "primaryArrow", "Yes");
    expect(elements).toHaveLength(2);
    expect(elements[1].text).toBe("Yes");
  });

  it("bindConnector creates a reciprocal binding that passes validation", () => {
    const cardA = createCard({ id: "n1", x: 0, y: 0, width: 100, height: 60, title: "Start" });
    const cardB = createCard({ id: "n2", x: 300, y: 0, width: 100, height: 60, title: "End" });
    const [arrow] = createConnector("arrow1", [100, 30], [300, 30]);
    const elements = [...cardA, ...cardB, arrow];
    bindConnector(elements, "arrow1", "n1", "n2");
    const validation = validateScene(elements);
    expect(validation.orphanConnectors).toEqual([]);
    expect(validation.valid).toBe(true);
    const arrowEl = elements.find((e) => e.id === "arrow1")!;
    expect(arrowEl.startBinding?.elementId).toBe("n1");
    expect(arrowEl.endBinding?.elementId).toBe("n2");
  });

  it("bindConnector throws when a referenced id does not exist", () => {
    const [arrow] = createConnector("arrow1", [0, 0], [10, 10]);
    expect(() => bindConnector([arrow], "arrow1", "missing-a", "missing-b")).toThrow();
  });
});

describe("createLegend", () => {
  it("produces one swatch and one label per item", () => {
    const elements = createLegend("legend1", 0, 0, [
      { colorFamily: "blue", label: "Process" },
      { colorFamily: "yellow", label: "Decision" },
    ]);
    expect(elements.filter((e) => e.type === "rectangle")).toHaveLength(2);
    expect(elements.filter((e) => e.type === "text")).toHaveLength(2);
  });
});

describe("createFooterHint / createSectionHeader / createCanvasFrame", () => {
  it("createFooterHint produces a single caption text element", () => {
    const el = createFooterHint("hint1", 0, 0, "Double-click any card to edit it.");
    expect(el.type).toBe("text");
    expect(el.text).toContain("Double-click");
  });

  it("createSectionHeader binds its title", () => {
    const [shape, text] = createSectionHeader("h1", 0, 0, 300, "In Progress");
    expect(shape.boundElements).toEqual([{ id: "h1-label", type: "text" }]);
    expect(text.text).toBe("In Progress");
  });

  it("createCanvasFrame produces a real Excalidraw frame element", () => {
    const frame = createCanvasFrame("frame1", 0, 0, 800, 600, "Section 1");
    expect(frame.type).toBe("frame");
    expect(frame.name).toBe("Section 1");
  });
});

describe("layout helpers", () => {
  it("distributeHorizontally lays out items left to right with a fixed gap", () => {
    const items = [
      { x: 0, y: 0, width: 100, height: 50 },
      { x: 0, y: 0, width: 150, height: 50 },
      { x: 0, y: 0, width: 80, height: 50 },
    ];
    const placed = distributeHorizontally(items, 10, 20);
    expect(placed[0].x).toBe(10);
    expect(placed[1].x).toBe(10 + 100 + 20);
    expect(placed[2].x).toBe(10 + 100 + 20 + 150 + 20);
  });

  it("distributeVertically lays out items top to bottom with a fixed gap", () => {
    const items = [
      { x: 0, y: 0, width: 100, height: 40 },
      { x: 0, y: 0, width: 100, height: 60 },
    ];
    const placed = distributeVertically(items, 5, 10);
    expect(placed[0].y).toBe(5);
    expect(placed[1].y).toBe(5 + 40 + 10);
  });

  it("alignCenters centers every item on the first item's horizontal center", () => {
    const items = [
      { x: 0, y: 0, width: 100, height: 20 },
      { x: 200, y: 0, width: 40, height: 20 },
    ];
    const aligned = alignCenters(items);
    const centerA = aligned[0].x + aligned[0].width / 2;
    const centerB = aligned[1].x + aligned[1].width / 2;
    expect(centerA).toBeCloseTo(centerB);
  });

  it("createGridLayout returns columns * rows non-overlapping cells", () => {
    const cells = createGridLayout({ originX: 0, originY: 0, columns: 3, rows: 2, cellWidth: 100, cellHeight: 50, gap: 10 });
    expect(cells).toHaveLength(6);
    expect(cells[1].x).toBe(110);
    expect(cells[3].y).toBe(60);
  });
});

describe("stable regeneration", () => {
  it("calling the same builder twice with the same input produces identical output", () => {
    const first = createCard({ id: "c1", x: 10, y: 20, width: 200, height: 100, title: "Task", body: "Details" });
    const second = createCard({ id: "c1", x: 10, y: 20, width: 200, height: 100, title: "Task", body: "Details" });
    expect(first).toEqual(second);
  });
});
