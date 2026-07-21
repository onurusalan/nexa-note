import { describe, expect, test } from "vitest";
import {
  EXPORT_PADDING_PX,
  auditSvgSecurity,
  computeApproximateBounds,
  estimateExportDimensions,
  generateExportFilename,
  resolveExportBackground,
  resolveExportSelection,
  sanitizeSvgString,
  stripInternalLinksForExport,
  validateExportDimensions,
  type ExportSelectionElement,
} from "../whiteboardExportGeometry";

function shape(overrides: Partial<ExportSelectionElement> = {}): ExportSelectionElement {
  return { id: "shape-1", type: "rectangle", isDeleted: false, ...overrides };
}

describe("resolveExportSelection", () => {
  test("returns the single selected shape with no relations", () => {
    const elements = [shape({ id: "a" }), shape({ id: "b" })];
    const result = resolveExportSelection(elements, { a: true });
    expect(result.map((e) => e.id)).toEqual(["a"]);
  });

  test("includes a selected shape's bound text", () => {
    const elements = [
      shape({ id: "a", boundElements: [{ id: "a-label", type: "text" }] }),
      shape({ id: "a-label", type: "text" }),
      shape({ id: "b" }),
    ];
    const result = resolveExportSelection(elements, { a: true });
    expect(result.map((e) => e.id).sort()).toEqual(["a", "a-label"]);
  });

  test("includes a selected connector's bound label", () => {
    const elements = [
      shape({ id: "arrow-1", type: "arrow", boundElements: [{ id: "arrow-1-label", type: "text" }] }),
      shape({ id: "arrow-1-label", type: "text" }),
    ];
    const result = resolveExportSelection(elements, { "arrow-1": true });
    expect(result.map((e) => e.id).sort()).toEqual(["arrow-1", "arrow-1-label"]);
  });

  test("includes every element in a selected group", () => {
    const elements = [
      shape({ id: "a", groupIds: ["g1"] }),
      shape({ id: "b", groupIds: ["g1"] }),
      shape({ id: "c", groupIds: ["g2"] }),
    ];
    const result = resolveExportSelection(elements, { a: true });
    expect(result.map((e) => e.id).sort()).toEqual(["a", "b"]);
  });

  test("includes a selected frame's contained elements", () => {
    const elements = [
      shape({ id: "frame-1", type: "frame" }),
      shape({ id: "child-1", frameId: "frame-1" }),
      shape({ id: "child-2", frameId: "frame-1" }),
      shape({ id: "outside" }),
    ];
    const result = resolveExportSelection(elements, { "frame-1": true });
    expect(result.map((e) => e.id).sort()).toEqual(["child-1", "child-2", "frame-1"]);
  });

  test("includes bound text pulled in only via a group", () => {
    const elements = [
      shape({ id: "a", groupIds: ["g1"] }),
      shape({ id: "b", groupIds: ["g1"], boundElements: [{ id: "b-label", type: "text" }] }),
      shape({ id: "b-label", type: "text" }),
    ];
    const result = resolveExportSelection(elements, { a: true });
    expect(result.map((e) => e.id).sort()).toEqual(["a", "b", "b-label"]);
  });

  test("excludes a soft-deleted element even if its id is marked selected", () => {
    const elements = [shape({ id: "a", isDeleted: true }), shape({ id: "b" })];
    const result = resolveExportSelection(elements, { a: true, b: true });
    expect(result.map((e) => e.id)).toEqual(["b"]);
  });

  test("empty selection resolves to an empty export set", () => {
    const elements = [shape({ id: "a" }), shape({ id: "b" })];
    expect(resolveExportSelection(elements, {})).toEqual([]);
  });

  test("selecting a connector does not pull in its distant start/end shapes", () => {
    const elements = [shape({ id: "node-a" }), shape({ id: "arrow-1", type: "arrow" }), shape({ id: "node-b" })];
    const result = resolveExportSelection(elements, { "arrow-1": true });
    expect(result.map((e) => e.id)).toEqual(["arrow-1"]);
  });

  test("selecting a shape does not pull in unrelated connectors touching it", () => {
    const elements = [shape({ id: "node-a" }), shape({ id: "arrow-1", type: "arrow" })];
    const result = resolveExportSelection(elements, { "node-a": true });
    expect(result.map((e) => e.id)).toEqual(["node-a"]);
  });

  test("a decision-branch-style selection includes the node and its label, not the other branch", () => {
    const elements = [
      shape({ id: "decision", type: "diamond" }),
      shape({ id: "arrow-yes", type: "arrow", boundElements: [{ id: "label-yes", type: "text" }] }),
      shape({ id: "label-yes", type: "text" }),
      shape({ id: "arrow-no", type: "arrow", boundElements: [{ id: "label-no", type: "text" }] }),
      shape({ id: "label-no", type: "text" }),
    ];
    const result = resolveExportSelection(elements, { "arrow-yes": true });
    expect(result.map((e) => e.id).sort()).toEqual(["arrow-yes", "label-yes"]);
  });
});

describe("computeApproximateBounds", () => {
  test("returns null for an empty array", () => {
    expect(computeApproximateBounds([])).toBeNull();
  });

  test("computes the bounding box of a single unrotated element", () => {
    const bounds = computeApproximateBounds([{ x: 10, y: 20, width: 100, height: 50, angle: 0 }]);
    expect(bounds).toEqual({ minX: 10, minY: 20, maxX: 110, maxY: 70 });
  });

  test("computes the union of several elements", () => {
    const bounds = computeApproximateBounds([
      { x: 0, y: 0, width: 10, height: 10, angle: 0 },
      { x: 100, y: 100, width: 10, height: 10, angle: 0 },
    ]);
    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 110, maxY: 110 });
  });

  test("a 90-degree rotated square has the same axis-aligned bounds as unrotated", () => {
    const bounds = computeApproximateBounds([{ x: 0, y: 0, width: 20, height: 20, angle: Math.PI / 2 }]);
    expect(bounds!.maxX - bounds!.minX).toBeCloseTo(20, 5);
    expect(bounds!.maxY - bounds!.minY).toBeCloseTo(20, 5);
  });

  test("rotating a wide, short element by 45 degrees grows its bounding-box height well past the element's own unrotated height", () => {
    // A 100x10 rectangle rotated 45 degrees has a *smaller* AABB width
    // than its unrotated width (its long axis no longer aligns with
    // the x-axis) but a much larger AABB height than its own original
    // 10px height — the real, verifiable effect of rotation here.
    const unrotated = computeApproximateBounds([{ x: 0, y: 0, width: 100, height: 10, angle: 0 }])!;
    const rotated = computeApproximateBounds([{ x: 0, y: 0, width: 100, height: 10, angle: Math.PI / 4 }])!;
    expect(rotated.maxY - rotated.minY).toBeGreaterThan(unrotated.maxY - unrotated.minY);
  });
});

describe("estimateExportDimensions", () => {
  test("returns zero dimensions for no elements", () => {
    expect(estimateExportDimensions([], "medium", 1)).toEqual({ width: 0, height: 0, megapixels: 0 });
  });

  test("applies padding once (not doubled by scale) around the content bounds", () => {
    const elements = [{ x: 0, y: 0, width: 100, height: 100, angle: 0 }];
    const estimate = estimateExportDimensions(elements, "small", 1);
    expect(estimate.width).toBe(100 + EXPORT_PADDING_PX.small * 2);
    expect(estimate.height).toBe(100 + EXPORT_PADDING_PX.small * 2);
  });

  test("scale multiplies the padded dimensions, not just the content", () => {
    const elements = [{ x: 0, y: 0, width: 100, height: 100, angle: 0 }];
    const at1x = estimateExportDimensions(elements, "none", 1);
    const at2x = estimateExportDimensions(elements, "none", 2);
    expect(at2x.width).toBe(at1x.width * 2);
    expect(at2x.height).toBe(at1x.height * 2);
  });

  test("estimates megapixels for a large scene at 4x scale", () => {
    const elements = [{ x: 0, y: 0, width: 4000, height: 4000, angle: 0 }];
    const estimate = estimateExportDimensions(elements, "none", 4);
    expect(estimate.width).toBe(16000);
    expect(estimate.megapixels).toBeGreaterThan(200);
  });

  test("rounds to integer pixel dimensions", () => {
    const elements = [{ x: 0, y: 0, width: 33.333, height: 10, angle: 0 }];
    const estimate = estimateExportDimensions(elements, "none", 1);
    expect(Number.isInteger(estimate.width)).toBe(true);
    expect(Number.isInteger(estimate.height)).toBe(true);
  });
});

describe("validateExportDimensions", () => {
  test("blocks zero/negative dimensions", () => {
    expect(validateExportDimensions({ width: 0, height: 0, megapixels: 0 }).safety).toBe("block");
  });

  test("blocks non-finite dimensions", () => {
    expect(validateExportDimensions({ width: Infinity, height: 100, megapixels: 0 }).safety).toBe("block");
    expect(validateExportDimensions({ width: NaN, height: 100, megapixels: 0 }).safety).toBe("block");
  });

  test("normal dimensions are ok with no message", () => {
    const result = validateExportDimensions({ width: 800, height: 600, megapixels: 0.48 });
    expect(result).toEqual({ safety: "ok", message: null });
  });

  test("warns above the warning threshold but below blocking", () => {
    const result = validateExportDimensions({ width: 8000, height: 8000, megapixels: 64 });
    expect(result.safety).toBe("warn");
    expect(result.message).toMatch(/large export/i);
  });

  test("blocks above the megapixel blocking threshold", () => {
    const result = validateExportDimensions({ width: 12000, height: 12000, megapixels: 144 });
    expect(result.safety).toBe("block");
    expect(result.message).toMatch(/too large/i);
  });

  test("blocks when a single side exceeds the max side limit even if megapixels are modest", () => {
    const result = validateExportDimensions({ width: 20000, height: 100, megapixels: 2 });
    expect(result.safety).toBe("block");
  });
});

describe("resolveExportBackground", () => {
  test("white always resolves to opaque white regardless of scene background", () => {
    expect(resolveExportBackground("white", "#123456")).toEqual({ exportBackground: true, viewBackgroundColor: "#ffffff" });
  });

  test("current uses the scene's own background color", () => {
    expect(resolveExportBackground("current", "#123456")).toEqual({ exportBackground: true, viewBackgroundColor: "#123456" });
  });

  test("current falls back to white when the scene background is empty", () => {
    expect(resolveExportBackground("current", "")).toEqual({ exportBackground: true, viewBackgroundColor: "#ffffff" });
  });

  test("transparent disables export background entirely", () => {
    expect(resolveExportBackground("transparent", "#123456").exportBackground).toBe(false);
  });
});

describe("generateExportFilename", () => {
  test("includes the sanitized title, a date-time stamp, and the extension", () => {
    const filename = generateExportFilename("My Board", "png");
    expect(filename).toMatch(/^My Board-\d{4}-\d{2}-\d{2}-\d{4}\.png$/);
  });

  test("sanitizes reserved filesystem characters", () => {
    const filename = generateExportFilename('Board: "Q1/Q2"?', "svg");
    expect(filename).not.toMatch(/[/\\?%*:|"<>]/);
  });

  test("falls back to a safe default for a blank title", () => {
    const filename = generateExportFilename("   ", "png");
    expect(filename.startsWith("whiteboard-")).toBe(true);
  });

  test("never contains a raw UUID as the visible base name for a titled board", () => {
    const filename = generateExportFilename("Roadmap", "png");
    expect(filename).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });
});

describe("stripInternalLinksForExport", () => {
  test("clears a nexanote:// page link", () => {
    const elements = [{ id: "a", link: "nexanote://page/11111111-1111-4111-8111-111111111111" }];
    const result = stripInternalLinksForExport(elements);
    expect(result[0].link).toBeNull();
  });

  test("leaves a real external link untouched", () => {
    const elements = [{ id: "a", link: "https://example.com" }];
    const result = stripInternalLinksForExport(elements);
    expect(result[0].link).toBe("https://example.com");
  });

  test("leaves an element with no link untouched", () => {
    const elements = [{ id: "a", link: null }];
    const result = stripInternalLinksForExport(elements);
    expect(result[0].link).toBeNull();
  });

  test("does not mutate the input array's objects", () => {
    const original = { id: "a", link: "nexanote://page/x" };
    const elements = [original];
    stripInternalLinksForExport(elements);
    expect(original.link).toBe("nexanote://page/x");
  });
});

describe("auditSvgSecurity", () => {
  test("flags a <script> element", () => {
    const issues = auditSvgSecurity("<svg><script>alert(1)</script></svg>");
    expect(issues.some((i) => i.rule === "script")).toBe(true);
  });

  test("flags an event-handler attribute", () => {
    const issues = auditSvgSecurity('<svg onload="alert(1)"></svg>');
    expect(issues.some((i) => i.rule === "event-handler")).toBe(true);
  });

  test("flags a foreignObject element", () => {
    const issues = auditSvgSecurity("<svg><foreignObject></foreignObject></svg>");
    expect(issues.some((i) => i.rule === "foreignObject")).toBe(true);
  });

  test("flags an external http(s) reference", () => {
    const issues = auditSvgSecurity('<svg><image href="https://evil.example/x.png"/></svg>');
    expect(issues.some((i) => i.rule === "external-reference")).toBe(true);
  });

  test("flags an internal asset URL", () => {
    const issues = auditSvgSecurity('<svg><image href="asset://localhost/Users/me/Library/x.png"/></svg>');
    expect(issues.some((i) => i.rule === "asset-url")).toBe(true);
  });

  test("flags a raw NexaNote page URI", () => {
    const issues = auditSvgSecurity('<svg><a href="nexanote://page/11111111-1111-4111-8111-111111111111"></a></svg>');
    expect(issues.some((i) => i.rule === "page-uuid")).toBe(true);
  });

  test("a clean, self-contained SVG has no issues", () => {
    const issues = auditSvgSecurity('<svg viewBox="0 0 100 100"><rect width="10" height="10" fill="#000"/></svg>');
    expect(issues).toEqual([]);
  });
});

describe("sanitizeSvgString", () => {
  test("removes a <script> element entirely", () => {
    const result = sanitizeSvgString("<svg><script>alert(1)</script><rect/></svg>");
    expect(result).not.toContain("<script");
    expect(result).toContain("<rect/>");
  });

  test("removes an event-handler attribute but keeps the element", () => {
    const result = sanitizeSvgString('<svg><rect onclick="alert(1)" width="10"/></svg>');
    expect(result).not.toMatch(/onclick/);
    expect(result).toContain('width="10"');
  });

  test("removes a foreignObject block", () => {
    const result = sanitizeSvgString("<svg><foreignObject><div>x</div></foreignObject><rect/></svg>");
    expect(result).not.toContain("foreignObject");
    expect(result).toContain("<rect/>");
  });

  test("sanitizing a clean SVG leaves it functionally unchanged", () => {
    const clean = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    expect(sanitizeSvgString(clean)).toBe(clean);
  });

  test("output of sanitizeSvgString never triggers auditSvgSecurity's script/event-handler/foreignObject checks", () => {
    const dirty = '<svg onload="x()"><script>y()</script><foreignObject>z</foreignObject><rect onclick="w()"/></svg>';
    const cleaned = sanitizeSvgString(dirty);
    const issues = auditSvgSecurity(cleaned);
    expect(issues.some((i) => ["script", "event-handler", "foreignObject"].includes(i.rule))).toBe(false);
  });
});
