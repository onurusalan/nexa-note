import { describe, expect, it } from "vitest";
import {
  clampPageNumber,
  clampZoom,
  computeFitPageScale,
  computeFitWidthScale,
  MAX_ZOOM,
  MIN_ZOOM,
  normalizeRotation,
  rotateLeft,
  rotateRight,
  zoomIn,
  zoomOut,
} from "../pdfViewerMath";

describe("clampZoom", () => {
  it("clamps below the minimum", () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
  });
  it("clamps above the maximum", () => {
    expect(clampZoom(10)).toBe(MAX_ZOOM);
  });
  it("leaves an in-range value unchanged", () => {
    expect(clampZoom(1.5)).toBe(1.5);
  });
});

describe("zoomIn / zoomOut", () => {
  it("increases by the step and clamps at the maximum", () => {
    expect(zoomIn(1)).toBeCloseTo(1.1);
    expect(zoomIn(MAX_ZOOM)).toBe(MAX_ZOOM);
  });
  it("decreases by the step and clamps at the minimum", () => {
    expect(zoomOut(1)).toBeCloseTo(0.9);
    expect(zoomOut(MIN_ZOOM)).toBe(MIN_ZOOM);
  });
  it("does not accumulate floating-point drift across repeated steps", () => {
    let scale = 1;
    for (let i = 0; i < 10; i += 1) scale = zoomIn(scale);
    expect(scale).toBeCloseTo(2, 5);
  });
});

describe("normalizeRotation / rotateLeft / rotateRight", () => {
  it("normalizes an already-valid value", () => {
    expect(normalizeRotation(90)).toBe(90);
  });
  it("normalizes a negative value", () => {
    expect(normalizeRotation(-90)).toBe(270);
  });
  it("normalizes a value beyond 360", () => {
    expect(normalizeRotation(450)).toBe(90);
  });
  it("rotateRight advances by 90 degrees and wraps", () => {
    expect(rotateRight(0)).toBe(90);
    expect(rotateRight(270)).toBe(0);
  });
  it("rotateLeft goes back by 90 degrees and wraps", () => {
    expect(rotateLeft(0)).toBe(270);
    expect(rotateLeft(90)).toBe(0);
  });
});

describe("computeFitWidthScale", () => {
  it("computes the scale that fits the container width exactly", () => {
    expect(computeFitWidthScale(800, 400)).toBe(2);
  });
  it("clamps an extreme result within zoom bounds", () => {
    expect(computeFitWidthScale(10000, 100)).toBe(MAX_ZOOM);
  });
  it("falls back to the default for a zero/negative dimension", () => {
    expect(computeFitWidthScale(0, 400)).toBe(1);
    expect(computeFitWidthScale(800, 0)).toBe(1);
  });
});

describe("computeFitPageScale", () => {
  it("uses the more constraining dimension", () => {
    // Page is 400x800; container is 800x400 — height is the binding constraint.
    expect(computeFitPageScale(800, 400, 400, 800)).toBe(0.5);
  });
  it("falls back to the default for an invalid dimension", () => {
    expect(computeFitPageScale(800, 600, 0, 800)).toBe(1);
  });
});

describe("clampPageNumber", () => {
  it("clamps below 1", () => {
    expect(clampPageNumber(0, 10)).toBe(1);
    expect(clampPageNumber(-5, 10)).toBe(1);
  });
  it("clamps above totalPages", () => {
    expect(clampPageNumber(999, 10)).toBe(10);
  });
  it("rounds a fractional value", () => {
    expect(clampPageNumber(3.7, 10)).toBe(4);
  });
  it("rejects NaN/Infinity safely by falling back to page 1", () => {
    expect(clampPageNumber(NaN, 10)).toBe(1);
    expect(clampPageNumber(Infinity, 10)).toBe(1);
  });
  it("returns 1 when totalPages is 0 (document not yet loaded)", () => {
    expect(clampPageNumber(5, 0)).toBe(1);
  });
});
