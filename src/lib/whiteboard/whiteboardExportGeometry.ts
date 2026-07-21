/**
 * Phase 11 — Excalidraw-independent export geometry/options logic,
 * split out from `whiteboardExport.ts` specifically so
 * `WhiteboardExportDialog.tsx` (reachable from the eagerly-loaded
 * `WhiteboardsHomeView`/`WhiteboardEditorView`) can compute a live
 * dimension estimate on every option change without ever statically
 * importing `@excalidraw/excalidraw` — see docs/WHITEBOARD_ARCHITECTURE.md
 * "Lazy Loading". The actual rendering (`performWhiteboardExport`, in
 * `whiteboardExport.ts`) uses Excalidraw's own `exportToBlob`/
 * `exportToSvg`, which compute their own authoritative bounds
 * internally from the elements array — this module's bounds math is
 * only ever used for the dialog's *estimate*, never for the real
 * render, so a lightweight own implementation here doesn't create a
 * second "geometry engine" competing with Excalidraw's for the actual
 * output (see docs/WHITEBOARD_EXPORT.md "Bounds").
 */

export type ExportScope = "entire-board" | "selection";
export type ExportFormat = "png" | "svg";
export type ExportBackground = "white" | "current" | "transparent";
export type ExportScale = 1 | 2 | 3 | 4;
export type ExportPadding = "none" | "small" | "medium" | "large";

export const EXPORT_SCALES: readonly ExportScale[] = [1, 2, 3, 4];

/** Deterministic scene-unit padding per option — applied once, never doubled by scale (scale multiplies the final raster/declared size, not this value). */
export const EXPORT_PADDING_PX: Record<ExportPadding, number> = {
  none: 0,
  small: 16,
  medium: 32,
  large: 64,
};

export interface ExportOptions {
  scope: ExportScope;
  format: ExportFormat;
  background: ExportBackground;
  scale: ExportScale;
  padding: ExportPadding;
}

// ---- Selection resolution ----

export interface ExportSelectionElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  boundElements?: readonly { id: string; type: string }[] | null;
  groupIds?: readonly string[];
  frameId?: string | null;
}

/**
 * Resolves "export current selection" into the real, structurally
 * complete set of elements to export — never just the raw selected
 * ids. Policy (documented, not implicit):
 *
 * 1. Start from the selected, non-deleted elements.
 * 2. Any element's bound children (bound text, a connector's label)
 *    always follow their container/connector.
 * 3. Any element sharing a group id with a selected element joins the
 *    export (whole-group semantics).
 * 4. A selected frame pulls in every element it contains
 *    (`frameId === frame.id`), matching Excalidraw's own
 *    frame-membership model.
 * 5. A second bound-element pass covers labels/text newly pulled in
 *    by steps 3/4 (e.g. a bound label on a connector that only joined
 *    via a group).
 *
 * Deliberately NOT included: a selected connector's start/end shapes
 * (selecting one arrow must not silently pull in two distant nodes —
 * and, transitively, whatever *they* connect to), and a selected
 * shape's connectors (the inverse — selecting a node must not pull in
 * every arrow touching it either). Only structural *children*
 * (bound text/labels, group members, frame contents) are implied by a
 * selection; sibling relationships never are.
 */
export function resolveExportSelection<T extends ExportSelectionElement>(
  elements: readonly T[],
  selectedElementIds: Readonly<Record<string, boolean>>,
): T[] {
  const live = elements.filter((el) => !el.isDeleted);
  const byId = new Map(live.map((el) => [el.id, el]));
  const initialIds = new Set(
    Object.keys(selectedElementIds).filter((id) => selectedElementIds[id] && byId.has(id)),
  );
  const resultIds = new Set<string>(initialIds);

  const selectedGroupIds = new Set<string>();
  for (const id of initialIds) {
    const el = byId.get(id)!;
    for (const g of el.groupIds ?? []) selectedGroupIds.add(g);
  }
  if (selectedGroupIds.size > 0) {
    for (const el of live) {
      if ((el.groupIds ?? []).some((g) => selectedGroupIds.has(g))) resultIds.add(el.id);
    }
  }

  for (const id of initialIds) {
    const el = byId.get(id)!;
    if (el.type === "frame") {
      for (const child of live) {
        if (child.frameId === el.id) resultIds.add(child.id);
      }
    }
  }

  // Bound-element pass, run last (and over the full accumulated set) so
  // it also covers anything pulled in only via groups/frames above.
  for (const id of Array.from(resultIds)) {
    const el = byId.get(id)!;
    for (const bound of el.boundElements ?? []) {
      if (byId.has(bound.id)) resultIds.add(bound.id);
    }
  }

  return live.filter((el) => resultIds.has(el.id));
}

// ---- Dimension safeguards ----

export interface ExportDimensionEstimate {
  width: number;
  height: number;
  megapixels: number;
}

const EMPTY_ESTIMATE: ExportDimensionEstimate = { width: 0, height: 0, megapixels: 0 };

export interface BoundedElement {
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
}

/**
 * A plain axis-aligned bounding box over `elements`, accounting for
 * rotation (each element's four corners are rotated about its own
 * center before folding into the overall min/max) — an approximation
 * good enough for the dialog's live estimate. The real export's
 * actual bounds come from Excalidraw's own exporter, not this
 * function — see the module doc comment.
 */
export function computeApproximateBounds(
  elements: readonly BoundedElement[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const angle = el.angle ?? 0;
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const corners: [number, number][] = [
      [el.x, el.y],
      [el.x + el.width, el.y],
      [el.x, el.y + el.height],
      [el.x + el.width, el.y + el.height],
    ];
    for (const [px, py] of corners) {
      const dx = px - cx;
      const dy = py - cy;
      const rx = cx + dx * Math.cos(angle) - dy * Math.sin(angle);
      const ry = cy + dx * Math.sin(angle) + dy * Math.cos(angle);
      if (rx < minX) minX = rx;
      if (ry < minY) minY = ry;
      if (rx > maxX) maxX = rx;
      if (ry > maxY) maxY = ry;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null;
  return { minX, minY, maxX, maxY };
}

export function estimateExportDimensions(
  elements: readonly BoundedElement[],
  padding: ExportPadding,
  scale: ExportScale,
): ExportDimensionEstimate {
  const bounds = computeApproximateBounds(elements);
  if (!bounds) return EMPTY_ESTIMATE;
  const paddingPx = EXPORT_PADDING_PX[padding];
  const width = Math.max(1, Math.round((bounds.maxX - bounds.minX + paddingPx * 2) * scale));
  const height = Math.max(1, Math.round((bounds.maxY - bounds.minY + paddingPx * 2) * scale));
  return { width, height, megapixels: Math.round(((width * height) / 1_000_000) * 100) / 100 };
}

export type DimensionSafety = "ok" | "warn" | "block";

// Conservative, well under typical browser/WebView 2D canvas area
// limits (commonly ~16384px per side and/or ~256-280 megapixels total
// depending on engine) — chosen with real margin, not tuned to a
// specific browser's exact cutoff.
const WARN_MEGAPIXELS = 40;
const BLOCK_MEGAPIXELS = 120;
const MAX_SIDE_PX = 16_000;

export function validateExportDimensions(estimate: ExportDimensionEstimate): {
  safety: DimensionSafety;
  message: string | null;
} {
  if (
    !Number.isFinite(estimate.width) ||
    !Number.isFinite(estimate.height) ||
    estimate.width <= 0 ||
    estimate.height <= 0
  ) {
    return { safety: "block", message: "There is nothing to export." };
  }
  if (estimate.width > MAX_SIDE_PX || estimate.height > MAX_SIDE_PX || estimate.megapixels >= BLOCK_MEGAPIXELS) {
    return {
      safety: "block",
      message: `This export would be ${estimate.width}×${estimate.height}px (${estimate.megapixels}MP) — too large to render safely. Reduce the scale or export a smaller selection.`,
    };
  }
  if (estimate.megapixels >= WARN_MEGAPIXELS) {
    return {
      safety: "warn",
      message: `This is a large export (${estimate.width}×${estimate.height}px, ${estimate.megapixels}MP) and may take a moment and noticeable memory.`,
    };
  }
  return { safety: "ok", message: null };
}

// ---- Background ----

export function resolveExportBackground(
  background: ExportBackground,
  sceneBackgroundColor: string,
): { exportBackground: boolean; viewBackgroundColor: string } {
  if (background === "transparent") return { exportBackground: false, viewBackgroundColor: sceneBackgroundColor };
  if (background === "white") return { exportBackground: true, viewBackgroundColor: "#ffffff" };
  return { exportBackground: true, viewBackgroundColor: sceneBackgroundColor || "#ffffff" };
}

// ---- Filename ----

function sanitizeFilenameBase(title: string): string {
  const trimmed = title.trim() || "whiteboard";
  return trimmed.replace(/[/\\?%*:|"<>]/g, "-").slice(0, 120);
}

/** `<title>-YYYY-MM-DD-HHmm.<ext>`, sanitized the same way the existing quick-export buttons sanitize filenames. */
export function generateExportFilename(title: string, extension: string): string {
  const base = sanitizeFilenameBase(title);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${base}-${stamp}.${extension}`;
}

// ---- Internal-link privacy ----

/**
 * Returns a shallow copy of `elements` with any `nexanote://page/<uuid>`
 * link cleared — page-link cards show a human-readable title on
 * canvas, but Excalidraw's own SVG exporter wraps a linked element in
 * a real `<a href="...">`, which would otherwise leak the raw
 * internal page URI into the exported file. The link is only ever
 * meaningful inside the live app, so removing it for a static export
 * loses nothing a viewer of the file could have used anyway. Never
 * mutates the input elements.
 */
export function stripInternalLinksForExport<T extends { link?: string | null }>(elements: readonly T[]): T[] {
  return elements.map((el) => (el.link && el.link.startsWith("nexanote://") ? { ...el, link: null } : el));
}

// ---- SVG security ----

export interface SvgSecurityIssue {
  rule: string;
  detail: string;
}

/** Read-only audit — used by tests and, defensively, before writing the file. */
export function auditSvgSecurity(svgString: string): SvgSecurityIssue[] {
  const issues: SvgSecurityIssue[] = [];
  if (/<script[\s>]/i.test(svgString)) issues.push({ rule: "script", detail: "contains a <script> element" });
  if (/\son[a-z]+\s*=/i.test(svgString)) issues.push({ rule: "event-handler", detail: "contains an on*= event handler attribute" });
  if (/<foreignObject[\s>]/i.test(svgString)) issues.push({ rule: "foreignObject", detail: "contains a <foreignObject> element" });
  if (/\b(?:href|src|xlink:href)\s*=\s*["'](?:https?:)?\/\//i.test(svgString)) {
    issues.push({ rule: "external-reference", detail: "references an external http(s) URL" });
  }
  if (/asset:|asset\.localhost/i.test(svgString)) issues.push({ rule: "asset-url", detail: "contains an internal asset URL" });
  if (/nexanote:\/\/page\//i.test(svgString)) issues.push({ rule: "page-uuid", detail: "contains a raw NexaNote page URI" });
  return issues;
}

/** Strips anything `auditSvgSecurity` would flag as unsafe — defense-in-depth on top of `stripInternalLinksForExport`/local-image re-resolution already preventing most of this upstream. */
export function sanitizeSvgString(svgString: string): string {
  return svgString
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"(?:[^"\\]|\\.)*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'(?:[^'\\]|\\.)*'/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
}
