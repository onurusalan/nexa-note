/**
 * Phase 12 — presentation viewport calculation. Imports Excalidraw at
 * module scope (`zoomToFitBounds`/`getCommonBounds`, both real, public,
 * documented exports of `@excalidraw/excalidraw` — never an
 * undocumented internal), so exactly like `whiteboardExport.ts` this
 * module must only ever be reached via a dynamic `await import(...)`,
 * never a static top-level import, from any eagerly-loaded file (see
 * docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading"). `WhiteboardPresentation.tsx`
 * (statically imported into the eager `WhiteboardEditorView`) only ever
 * reaches this module through a dynamic import inside its own handlers,
 * exactly like `WhiteboardExportDialog`/`WhiteboardEditorView` already
 * do for `whiteboardExport.ts`.
 *
 * Deliberately thin: `zoomToFitBounds` already solves "fit these
 * bounds into this viewport, respecting a reserved safe area and zoom
 * clamps" correctly — this module doesn't reimplement that math, it
 * just gives it a presentation-shaped call surface. The genuinely
 * Excalidraw-free pieces (interpolation, transition duration, bounds
 * arithmetic) live in `presentationViewportMath.ts` instead, so they
 * can actually be unit-tested — see that module's doc comment for why
 * this file itself has no direct unit tests of its own (Playwright
 * covers it instead, the same split `whiteboardExport.ts` already
 * established for its own Excalidraw-dependent half).
 */

import { zoomToFitBounds, getCommonBounds } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { padDegenerateBounds, type PresentationBounds, type PresentationViewportTarget } from "./presentationViewportMath";

export type { PresentationBounds, PresentationViewportTarget } from "./presentationViewportMath";
export { frameSlideBounds, interpolatePresentationViewport, resolveTransitionDurationMs } from "./presentationViewportMath";

export interface HudSafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

// Comfortably inside typical Excalidraw zoom limits (10%–3000%), and
// clamped by `zoomToFitBounds` itself — chosen so a tiny frame never
// zooms in absurdly far and a huge frame never zooms out to
// illegibility, without hand-tuning per scene.
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 4;
// Leaves a small breathing margin around fitted content so slide edges
// never touch the very edge of the viewport.
const VIEWPORT_ZOOM_FACTOR = 0.92;

/** Real scene bounds for the frameless-fallback and overview slides, via Excalidraw's own `getCommonBounds` — never a second geometry engine. Returns `null` for an empty or all-non-finite scene (defensive fallback, not a thrown exception). */
export function computeFullSceneBounds(elements: readonly ExcalidrawElement[]): PresentationBounds | null {
  const nonDeleted = elements.filter((el) => !el.isDeleted);
  if (nonDeleted.length === 0) return null;
  const bounds = getCommonBounds(nonDeleted);
  if (!bounds.every((n) => Number.isFinite(n))) return null;
  return bounds;
}

/**
 * Fits `bounds` into the current viewport (`appState.width`/`height`),
 * reserving `hudSafeArea` pixels around the edges so slide content
 * never renders under the HUD, and clamping zoom to a safe range.
 * Never returns a viewport target with an undo-history side effect —
 * callers are responsible for committing the result with
 * `captureUpdate: CaptureUpdateAction.NEVER`.
 */
export function calculatePresentationViewport({
  bounds,
  appState,
  hudSafeArea,
}: {
  bounds: PresentationBounds;
  appState: Pick<AppState, "width" | "height">;
  hudSafeArea?: Partial<HudSafeArea>;
}): PresentationViewportTarget {
  const safeBounds = padDegenerateBounds(bounds);
  const result = zoomToFitBounds({
    bounds: safeBounds,
    appState: appState as AppState,
    canvasOffsets: hudSafeArea,
    fitToViewport: true,
    viewportZoomFactor: VIEWPORT_ZOOM_FACTOR,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
  });
  return {
    scrollX: result.appState.scrollX,
    scrollY: result.appState.scrollY,
    zoom: result.appState.zoom.value,
  };
}
