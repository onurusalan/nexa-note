/**
 * Pure, DOM/PDF.js-free math for the PDF viewer's zoom/rotation/page-
 * navigation model — kept separate from the rendering components so it's
 * trivially unit-testable. See docs/PDF_ARCHITECTURE.md "Zoom" and
 * "Rotation" for the chosen bounds and their rationale.
 */

/** 25% — below this, page content becomes illegible and thumbnails would be a strictly better way to browse. */
export const MIN_ZOOM = 0.25;
/** 400% — a generous upper bound; higher offers no real readability benefit and risks excessive canvas memory on large pages. */
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 0.1;
export const DEFAULT_ZOOM = 1;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

/** Rounds to avoid floating-point drift (e.g. `0.1 + 0.2`) accumulating across repeated zoom-in/out clicks. */
function roundZoom(scale: number): number {
  return Math.round(scale * 100) / 100;
}

export function zoomIn(scale: number): number {
  return clampZoom(roundZoom(scale + ZOOM_STEP));
}

export function zoomOut(scale: number): number {
  return clampZoom(roundZoom(scale - ZOOM_STEP));
}

/** Always returns one of `0 | 90 | 180 | 270`, regardless of how far `rotation` has drifted (including negative values). */
export function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  const normalized = ((rotation % 360) + 360) % 360;
  return normalized as 0 | 90 | 180 | 270;
}

export function rotateLeft(rotation: number): 0 | 90 | 180 | 270 {
  return normalizeRotation(rotation - 90);
}

export function rotateRight(rotation: number): 0 | 90 | 180 | 270 {
  return normalizeRotation(rotation + 90);
}

/** Scale that fits an unscaled page's width exactly into `containerWidth`. */
export function computeFitWidthScale(containerWidth: number, unscaledPageWidth: number): number {
  if (containerWidth <= 0 || unscaledPageWidth <= 0) return DEFAULT_ZOOM;
  return clampZoom(containerWidth / unscaledPageWidth);
}

/** Scale that fits an unscaled page entirely within `containerWidth`x`containerHeight`. */
export function computeFitPageScale(
  containerWidth: number,
  containerHeight: number,
  unscaledPageWidth: number,
  unscaledPageHeight: number,
): number {
  if (containerWidth <= 0 || containerHeight <= 0 || unscaledPageWidth <= 0 || unscaledPageHeight <= 0) {
    return DEFAULT_ZOOM;
  }
  return clampZoom(Math.min(containerWidth / unscaledPageWidth, containerHeight / unscaledPageHeight));
}

/** Clamps and rounds a candidate page number into `[1, totalPages]` — the single source of truth for "direct page input" validation. */
export function clampPageNumber(candidate: number, totalPages: number): number {
  if (totalPages <= 0) return 1;
  if (!Number.isFinite(candidate)) return 1;
  return Math.min(totalPages, Math.max(1, Math.round(candidate)));
}
