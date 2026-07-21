import { describe, expect, test } from "vitest";
import {
  frameSlideBounds,
  interpolatePresentationViewport,
  padDegenerateBounds,
  resolveTransitionDurationMs,
} from "../presentationViewportMath";

describe("frameSlideBounds", () => {
  test("converts a frame's x/y/width/height into an [x1,y1,x2,y2] tuple", () => {
    expect(frameSlideBounds({ x: 10, y: 20, width: 100, height: 50 })).toEqual([10, 20, 110, 70]);
  });
});

describe("padDegenerateBounds", () => {
  test("leaves a normal, non-degenerate bounds box unchanged", () => {
    expect(padDegenerateBounds([0, 0, 100, 50])).toEqual([0, 0, 100, 50]);
  });

  test("pads a zero-width bounds box to a minimum span", () => {
    const [x1, y1, x2, y2] = padDegenerateBounds([100, 100, 100, 200]);
    expect(x2 - x1).toBeGreaterThanOrEqual(1);
    expect(y2 - y1).toBe(100);
    // Symmetric around the original point.
    expect((x1 + x2) / 2).toBeCloseTo(100);
  });

  test("pads a zero-height bounds box to a minimum span", () => {
    const [, y1, , y2] = padDegenerateBounds([0, 50, 100, 50]);
    expect(y2 - y1).toBeGreaterThanOrEqual(1);
  });

  test("pads a single point (zero width and height) in both axes", () => {
    const [x1, y1, x2, y2] = padDegenerateBounds([10, 10, 10, 10]);
    expect(x2 - x1).toBeGreaterThanOrEqual(1);
    expect(y2 - y1).toBeGreaterThanOrEqual(1);
  });
});

describe("interpolatePresentationViewport", () => {
  const from = { scrollX: 0, scrollY: 0, zoom: 1 };
  const to = { scrollX: 100, scrollY: 200, zoom: 2 };

  test("t=0 returns the start value", () => {
    expect(interpolatePresentationViewport(from, to, 0)).toEqual(from);
  });
  test("t=1 returns the end value", () => {
    expect(interpolatePresentationViewport(from, to, 1)).toEqual(to);
  });
  test("t=0.5 returns the midpoint", () => {
    expect(interpolatePresentationViewport(from, to, 0.5)).toEqual({ scrollX: 50, scrollY: 100, zoom: 1.5 });
  });
  test("clamps t below 0", () => {
    expect(interpolatePresentationViewport(from, to, -5)).toEqual(from);
  });
  test("clamps t above 1 — a stale/late frame can never overshoot the target", () => {
    expect(interpolatePresentationViewport(from, to, 5)).toEqual(to);
  });
});

describe("resolveTransitionDurationMs", () => {
  test("instant mode is always zero duration", () => {
    expect(resolveTransitionDurationMs("instant", false)).toBe(0);
    expect(resolveTransitionDurationMs("instant", true)).toBe(0);
  });
  test("smooth mode has a real nonzero duration", () => {
    expect(resolveTransitionDurationMs("smooth", false)).toBeGreaterThan(0);
  });
  test("smooth mode resolves to instant (zero) under prefers-reduced-motion", () => {
    expect(resolveTransitionDurationMs("smooth", true)).toBe(0);
  });
});
