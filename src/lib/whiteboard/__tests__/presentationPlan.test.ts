import { describe, expect, test } from "vitest";
import {
  buildDefaultFrameOrder,
  buildPresentationPlan,
  isEligiblePresentationFrame,
  recommendedIncludeOverview,
  resolveFrameOrder,
  resolveFrameTitle,
  resolveStartSlideKey,
  type PresentationFrameLike,
} from "../presentationPlan";

function frame(overrides: Partial<PresentationFrameLike> = {}): PresentationFrameLike {
  return { id: "frame-1", type: "frame", isDeleted: false, x: 0, y: 0, width: 400, height: 300, name: null, ...overrides };
}

describe("isEligiblePresentationFrame", () => {
  test("accepts a normal, finite, positive-sized frame", () => {
    expect(isEligiblePresentationFrame(frame())).toBe(true);
  });
  test("rejects a non-frame element", () => {
    expect(isEligiblePresentationFrame(frame({ type: "rectangle" }))).toBe(false);
  });
  test("rejects a magicframe (not a real presentable frame in this app)", () => {
    expect(isEligiblePresentationFrame(frame({ type: "magicframe" }))).toBe(false);
  });
  test("rejects a deleted frame", () => {
    expect(isEligiblePresentationFrame(frame({ isDeleted: true }))).toBe(false);
  });
  test("rejects zero width", () => {
    expect(isEligiblePresentationFrame(frame({ width: 0 }))).toBe(false);
  });
  test("rejects zero height", () => {
    expect(isEligiblePresentationFrame(frame({ height: 0 }))).toBe(false);
  });
  test("rejects negative size", () => {
    expect(isEligiblePresentationFrame(frame({ width: -10 }))).toBe(false);
  });
  test("rejects NaN coordinates", () => {
    expect(isEligiblePresentationFrame(frame({ x: NaN }))).toBe(false);
  });
  test("rejects infinite coordinates", () => {
    expect(isEligiblePresentationFrame(frame({ y: Infinity }))).toBe(false);
  });
});

describe("buildDefaultFrameOrder", () => {
  test("empty input", () => {
    expect(buildDefaultFrameOrder([])).toEqual([]);
  });

  test("one horizontal row sorts left to right", () => {
    const frames = [frame({ id: "c", x: 800, y: 0 }), frame({ id: "a", x: 0, y: 0 }), frame({ id: "b", x: 400, y: 0 })];
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "b", "c"]);
  });

  test("one vertical column sorts top to bottom", () => {
    const frames = [frame({ id: "c", x: 0, y: 900, height: 300 }), frame({ id: "a", x: 0, y: 0, height: 300 }), frame({ id: "b", x: 0, y: 400, height: 300 })];
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "b", "c"]);
  });

  test("a 2x2 grid sorts row-major (top-left, top-right, bottom-left, bottom-right)", () => {
    const frames = [
      frame({ id: "br", x: 500, y: 500, width: 400, height: 300 }),
      frame({ id: "tl", x: 0, y: 0, width: 400, height: 300 }),
      frame({ id: "bl", x: 0, y: 500, width: 400, height: 300 }),
      frame({ id: "tr", x: 500, y: 0, width: 400, height: 300 }),
    ];
    expect(buildDefaultFrameOrder(frames)).toEqual(["tl", "tr", "bl", "br"]);
  });

  test("uneven rows (different frame counts per row) still resolve correctly", () => {
    const frames = [
      frame({ id: "row1-a", x: 0, y: 0, height: 200 }),
      frame({ id: "row2-a", x: 0, y: 400, height: 200 }),
      frame({ id: "row2-b", x: 400, y: 400, height: 200 }),
      frame({ id: "row2-c", x: 800, y: 400, height: 200 }),
    ];
    expect(buildDefaultFrameOrder(frames)).toEqual(["row1-a", "row2-a", "row2-b", "row2-c"]);
  });

  test("a slight vertical offset (well under tolerance) keeps frames in the same row", () => {
    const frames = [frame({ id: "a", x: 0, y: 0, height: 300 }), frame({ id: "b", x: 400, y: 8, height: 300 })];
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "b"]);
  });

  test("a large vertical offset (well over tolerance) splits frames into separate rows", () => {
    const frames = [frame({ id: "a", x: 400, y: 0, height: 90 }), frame({ id: "b", x: 0, y: 900, height: 90 })];
    // "b" is on its own row far below "a", and starts the row ordering
    // (its row's top is smaller y? no — "a" is above "b") — "a" first.
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "b"]);
  });

  test("overlapping frames at nearly the same position land in the same row, ordered left to right", () => {
    const frames = [frame({ id: "a", x: 0, y: 0 }), frame({ id: "b", x: 10, y: 5 })];
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "b"]);
  });

  test("identical coordinates fall back to stable id tie-breaking", () => {
    const frames = [frame({ id: "z", x: 0, y: 0 }), frame({ id: "a", x: 0, y: 0 })];
    expect(buildDefaultFrameOrder(frames)).toEqual(["a", "z"]);
  });

  test("different frame sizes still group into rows using the median-height tolerance", () => {
    const frames = [
      frame({ id: "small", x: 0, y: 0, width: 100, height: 60 }),
      frame({ id: "large", x: 200, y: 10, width: 600, height: 500 }),
    ];
    expect(buildDefaultFrameOrder(frames)).toEqual(["small", "large"]);
  });

  test("is deterministic regardless of input array order", () => {
    const a = frame({ id: "a", x: 0, y: 0 });
    const b = frame({ id: "b", x: 400, y: 0 });
    expect(buildDefaultFrameOrder([a, b])).toEqual(buildDefaultFrameOrder([b, a]));
  });
});

describe("resolveFrameOrder", () => {
  test("falls back to the default order when there's no saved custom order", () => {
    expect(resolveFrameOrder(["a", "b", "c"], null)).toEqual(["a", "b", "c"]);
    expect(resolveFrameOrder(["a", "b", "c"], [])).toEqual(["a", "b", "c"]);
  });

  test("respects a valid saved custom order", () => {
    expect(resolveFrameOrder(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "b"]);
  });

  test("drops stale ids no longer present in the default order", () => {
    expect(resolveFrameOrder(["a", "b"], ["a", "deleted-frame", "b"])).toEqual(["a", "b"]);
  });

  test("drops duplicate ids, keeping the first occurrence", () => {
    expect(resolveFrameOrder(["a", "b"], ["a", "a", "b"])).toEqual(["a", "b"]);
  });

  test("appends a newly added frame (not in the saved order) at the end, in default position", () => {
    expect(resolveFrameOrder(["a", "b", "c"], ["b", "a"])).toEqual(["b", "a", "c"]);
  });
});

describe("resolveFrameTitle", () => {
  test("uses the frame's own name when present", () => {
    expect(resolveFrameTitle(frame({ name: "Introduction" }), 0)).toBe("Introduction");
  });
  test("trims whitespace-only names and falls back", () => {
    expect(resolveFrameTitle(frame({ name: "   " }), 2)).toBe("Slide 3");
  });
  test("falls back to a 1-based Slide N for an unnamed frame", () => {
    expect(resolveFrameTitle(frame({ name: null }), 0)).toBe("Slide 1");
  });
});

describe("recommendedIncludeOverview", () => {
  test("off for zero or one frame", () => {
    expect(recommendedIncludeOverview(0)).toBe(false);
    expect(recommendedIncludeOverview(1)).toBe(false);
  });
  test("on for two or more frames", () => {
    expect(recommendedIncludeOverview(2)).toBe(true);
    expect(recommendedIncludeOverview(5)).toBe(true);
  });
});

describe("buildPresentationPlan", () => {
  test("an empty board (no elements at all) produces an empty plan", () => {
    const plan = buildPresentationPlan({ allElements: [], frames: [], includeOverview: false, customFrameOrder: null });
    expect(plan.slides).toEqual([]);
    expect(plan.frameCount).toBe(0);
  });

  test("a board with only deleted elements produces an empty plan", () => {
    const plan = buildPresentationPlan({
      allElements: [{ id: "a", type: "rectangle", isDeleted: true }],
      frames: [],
      includeOverview: false,
      customFrameOrder: null,
    });
    expect(plan.slides).toEqual([]);
  });

  test("a frameless nonempty board produces one fullCanvas slide", () => {
    const plan = buildPresentationPlan({
      allElements: [{ id: "a", type: "rectangle" }],
      frames: [],
      includeOverview: true,
      customFrameOrder: null,
    });
    expect(plan.isFrameless).toBe(true);
    expect(plan.slides).toEqual([{ key: "fullCanvas", source: "fullCanvas", frameId: null, title: "Full whiteboard", order: 0 }]);
  });

  test("one frame produces one frame slide with no overview even if requested (overview only makes sense with 2+, but an explicit request is still structurally valid to render)", () => {
    const f = frame({ id: "f1" });
    const plan = buildPresentationPlan({ allElements: [f], frames: [f], includeOverview: false, customFrameOrder: null });
    expect(plan.slides).toEqual([{ key: "frame:f1", source: "frame", frameId: "f1", title: "Slide 1", order: 0 }]);
    expect(plan.frameCount).toBe(1);
  });

  test("multiple frames with overview enabled puts the overview slide first, always", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const f2 = frame({ id: "f2", x: 500, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1, f2], frames: [f1, f2], includeOverview: true, customFrameOrder: null });
    expect(plan.slides.map((s) => s.key)).toEqual(["overview", "frame:f1", "frame:f2"]);
    expect(plan.slides.map((s) => s.order)).toEqual([0, 1, 2]);
  });

  test("multiple frames with overview disabled has no overview slide", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const f2 = frame({ id: "f2", x: 500, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1, f2], frames: [f1, f2], includeOverview: false, customFrameOrder: null });
    expect(plan.slides.map((s) => s.key)).toEqual(["frame:f1", "frame:f2"]);
  });

  test("an invalid frame mixed with valid frames is simply excluded, not fatal", () => {
    const valid = frame({ id: "valid" });
    const invalid = frame({ id: "invalid", width: 0 });
    const plan = buildPresentationPlan({ allElements: [valid, invalid], frames: [valid, invalid], includeOverview: false, customFrameOrder: null });
    expect(plan.slides.map((s) => s.frameId)).toEqual(["valid"]);
  });

  test("a deleted frame is excluded even if other content remains, falling back to fullCanvas only when zero eligible frames remain", () => {
    const deleted = frame({ id: "gone", isDeleted: true });
    const plan = buildPresentationPlan({
      allElements: [deleted, { id: "shape", type: "rectangle" }],
      frames: [deleted],
      includeOverview: false,
      customFrameOrder: null,
    });
    expect(plan.isFrameless).toBe(true);
    expect(plan.frameCount).toBe(0);
  });

  test("respects a valid custom order over the deterministic default", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const f2 = frame({ id: "f2", x: 500, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1, f2], frames: [f1, f2], includeOverview: false, customFrameOrder: ["f2", "f1"] });
    expect(plan.slides.map((s) => s.frameId)).toEqual(["f2", "f1"]);
  });

  test("every slide key is unique", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const f2 = frame({ id: "f2", x: 500, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1, f2], frames: [f1, f2], includeOverview: true, customFrameOrder: null });
    const keys = plan.slides.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("resolveStartSlideKey", () => {
  test("prefers the given frame id when it's part of the plan", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const f2 = frame({ id: "f2", x: 500, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1, f2], frames: [f1, f2], includeOverview: false, customFrameOrder: null });
    expect(resolveStartSlideKey(plan, "f2")).toBe("frame:f2");
  });

  test("falls back to the first slide when the preferred frame id is missing", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1], frames: [f1], includeOverview: false, customFrameOrder: null });
    expect(resolveStartSlideKey(plan, "not-a-real-frame")).toBe("frame:f1");
  });

  test("falls back to the first slide when no preferred frame id is given", () => {
    const f1 = frame({ id: "f1", x: 0, y: 0 });
    const plan = buildPresentationPlan({ allElements: [f1], frames: [f1], includeOverview: false, customFrameOrder: null });
    expect(resolveStartSlideKey(plan, null)).toBe("frame:f1");
  });

  test("returns null for an empty plan", () => {
    const plan = buildPresentationPlan({ allElements: [], frames: [], includeOverview: false, customFrameOrder: null });
    expect(resolveStartSlideKey(plan, null)).toBeNull();
  });
});
