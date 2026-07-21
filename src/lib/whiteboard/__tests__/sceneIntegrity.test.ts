import { describe, expect, test } from "vitest";
import {
  findInvalidFrameReferences,
  findNonFiniteGeometry,
  findUnsafeLinks,
  validateCanonicalScene,
  type CanonicalSceneElement,
} from "../sceneIntegrity";

function el(overrides: Partial<CanonicalSceneElement> = {}): CanonicalSceneElement {
  return {
    id: "el-1",
    type: "rectangle",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    angle: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    ...overrides,
  };
}

describe("findNonFiniteGeometry", () => {
  test("accepts a normal, finite element", () => {
    expect(findNonFiniteGeometry([el()])).toEqual([]);
  });
  test("flags NaN x", () => {
    expect(findNonFiniteGeometry([el({ x: NaN })])).toEqual(['el-1: x is not a finite number (NaN)']);
  });
  test("flags Infinity width", () => {
    expect(findNonFiniteGeometry([el({ width: Infinity })])).toHaveLength(1);
  });
  test("flags non-finite version", () => {
    expect(findNonFiniteGeometry([el({ version: NaN })])).toHaveLength(1);
  });
  test("flags non-finite versionNonce", () => {
    expect(findNonFiniteGeometry([el({ versionNonce: Infinity })])).toHaveLength(1);
  });
  test("flags non-finite angle", () => {
    expect(findNonFiniteGeometry([el({ angle: NaN })])).toHaveLength(1);
  });
  test("ignores an absent (undefined) optional field rather than flagging it", () => {
    expect(findNonFiniteGeometry([el({ version: undefined, versionNonce: undefined })])).toEqual([]);
  });
  test("reports multiple problems on the same element together", () => {
    expect(findNonFiniteGeometry([el({ x: NaN, version: NaN })])).toHaveLength(2);
  });
});

describe("findInvalidFrameReferences", () => {
  test("no frameId is fine", () => {
    expect(findInvalidFrameReferences([el()])).toEqual([]);
  });
  test("a frameId pointing at a real frame element is fine", () => {
    const frame = el({ id: "frame-1", type: "frame" });
    const child = el({ id: "child-1", frameId: "frame-1" });
    expect(findInvalidFrameReferences([frame, child])).toEqual([]);
  });
  test("a frameId pointing at a missing element is flagged", () => {
    const child = el({ id: "child-1", frameId: "does-not-exist" });
    expect(findInvalidFrameReferences([child])).toHaveLength(1);
  });
  test("a frameId pointing at a non-frame element is flagged", () => {
    const notAFrame = el({ id: "shape-1", type: "rectangle" });
    const child = el({ id: "child-1", frameId: "shape-1" });
    expect(findInvalidFrameReferences([notAFrame, child])).toHaveLength(1);
  });
  test("a frameId pointing at a deleted frame is flagged", () => {
    const frame = el({ id: "frame-1", type: "frame", isDeleted: true });
    const child = el({ id: "child-1", frameId: "frame-1" });
    expect(findInvalidFrameReferences([frame, child])).toHaveLength(1);
  });
  test("a deleted element's own stale frameId is not flagged", () => {
    const child = el({ id: "child-1", frameId: "does-not-exist", isDeleted: true });
    expect(findInvalidFrameReferences([child])).toEqual([]);
  });
});

describe("findUnsafeLinks", () => {
  test("no link is fine", () => {
    expect(findUnsafeLinks([el()])).toEqual([]);
  });
  test("a valid page link is fine", () => {
    expect(findUnsafeLinks([el({ link: "nexanote://page/11111111-1111-4111-8111-111111111111" })])).toEqual([]);
  });
  test("a malformed nexanote link is flagged", () => {
    expect(findUnsafeLinks([el({ link: "nexanote://page/" })])).toHaveLength(1);
  });
  test("an embedded asset: URL is flagged", () => {
    expect(findUnsafeLinks([el({ link: "asset://localhost/some/path.png" })])).toHaveLength(1);
  });
  test("an embedded absolute macOS path is flagged", () => {
    expect(findUnsafeLinks([el({ link: "/Users/someone/Library/Application Support/whatever.png" })])).toHaveLength(1);
  });
  test("a real external https link is fine (not this app's concern to block)", () => {
    expect(findUnsafeLinks([el({ link: "https://example.com" })])).toEqual([]);
  });
});

describe("validateCanonicalScene", () => {
  test("a clean scene is valid", () => {
    const result = validateCanonicalScene([el()]);
    expect(result.valid).toBe(true);
  });

  test("combines structural checks (from templateValidation.ts) with canonical-only checks", () => {
    const duplicate = [el({ id: "dup" }), el({ id: "dup" })];
    const result = validateCanonicalScene(duplicate);
    expect(result.valid).toBe(false);
    expect(result.duplicateIds).toEqual(["dup"]);
  });

  test("a non-finite geometry value alone makes the scene invalid", () => {
    const result = validateCanonicalScene([el({ x: NaN })]);
    expect(result.valid).toBe(false);
    expect(result.nonFiniteGeometry).toHaveLength(1);
  });

  test("an invalid frame reference alone makes the scene invalid", () => {
    const result = validateCanonicalScene([el({ frameId: "missing" })]);
    expect(result.valid).toBe(false);
    expect(result.invalidFrameReferences).toHaveLength(1);
  });

  test("an unsafe link alone makes the scene invalid", () => {
    const result = validateCanonicalScene([el({ link: "asset://leak" })]);
    expect(result.valid).toBe(false);
    expect(result.unsafeLinks).toHaveLength(1);
  });
});
