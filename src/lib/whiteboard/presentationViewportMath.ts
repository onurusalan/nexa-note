/**
 * Phase 12 — the genuinely Excalidraw-free slice of presentation
 * viewport math, split out from `presentationViewport.ts` specifically
 * so it's unit-testable: importing `@excalidraw/excalidraw` itself
 * (for `zoomToFitBounds`/`getCommonBounds`) is not resolvable under
 * Vitest's Node-ESM module resolution in this repo (a `roughjs`
 * subpath-extension mismatch inside the package's own bundle) — the
 * same reason no other whiteboard test file imports that package
 * directly; Excalidraw-dependent rendering logic elsewhere in this
 * codebase (`whiteboardExport.ts`, `whiteboardThumbnail.ts`, …) is
 * always validated by Playwright instead. See
 * docs/WHITEBOARD_PRESENTATION_MODE.md "Testing".
 */

export type PresentationBounds = readonly [number, number, number, number];

export interface PresentationViewportTarget {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** A frame element's own declared bounds — already exact and authoritative, no estimation needed. */
export function frameSlideBounds(frame: { x: number; y: number; width: number; height: number }): PresentationBounds {
  return [frame.x, frame.y, frame.x + frame.width, frame.y + frame.height];
}

const MIN_BOUNDS_SPAN = 1;

/** Guards against a degenerate (zero-width/height) bounds box producing a division by zero inside `zoomToFitBounds`'s fit-to-viewport math. */
export function padDegenerateBounds([x1, y1, x2, y2]: PresentationBounds): PresentationBounds {
  const width = x2 - x1;
  const height = y2 - y1;
  if (width >= MIN_BOUNDS_SPAN && height >= MIN_BOUNDS_SPAN) return [x1, y1, x2, y2];
  const padX = width < MIN_BOUNDS_SPAN ? (MIN_BOUNDS_SPAN - width) / 2 : 0;
  const padY = height < MIN_BOUNDS_SPAN ? (MIN_BOUNDS_SPAN - height) / 2 : 0;
  return [x1 - padX, y1 - padY, x2 + padX, y2 + padY];
}

/** Linear scroll/zoom interpolation for the "smooth" transition mode — `t` is clamped to `[0, 1]`, so a caller can never overshoot past the target from a stray timing bug. */
export function interpolatePresentationViewport(
  from: PresentationViewportTarget,
  to: PresentationViewportTarget,
  t: number,
): PresentationViewportTarget {
  const clampedT = clamp(t, 0, 1);
  return {
    scrollX: from.scrollX + (to.scrollX - from.scrollX) * clampedT,
    scrollY: from.scrollY + (to.scrollY - from.scrollY) * clampedT,
    zoom: from.zoom + (to.zoom - from.zoom) * clampedT,
  };
}

const SMOOTH_TRANSITION_DURATION_MS = 260;

/** `smooth` resolves to a real animated duration unless `prefersReducedMotion` is set, in which case every mode behaves as instant. */
export function resolveTransitionDurationMs(mode: "instant" | "smooth", prefersReducedMotion: boolean): number {
  if (mode === "instant" || prefersReducedMotion) return 0;
  return SMOOTH_TRANSITION_DURATION_MS;
}
