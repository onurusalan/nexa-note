/**
 * Phase 12 — real, rendered slide thumbnails for the presentation
 * setup panel and slide navigator. Reuses the Phase 9/11 static
 * renderer (`renderWhiteboardThumbnail`, already Excalidraw-dependent)
 * and the Phase 11 structural selection resolver
 * (`resolveExportSelection`) rather than mounting a second live
 * Excalidraw editor or building a second scene-rendering path — a
 * frame slide's thumbnail is exactly "export a selection of one frame"
 * with the frame's own id as the sole selected id, which already pulls
 * in the frame's contained elements, their bound labels, and group
 * members via the exact same structural policy Phase 11 established.
 *
 * Imports Excalidraw transitively (via `whiteboardThumbnail.ts`), so
 * this module must only ever be reached via a dynamic `await import(...)`,
 * never a static top-level import, from any eagerly-loaded file (see
 * docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading").
 */

import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { renderWhiteboardThumbnail } from "./whiteboardThumbnail";
import { resolveExportSelection } from "./whiteboardExportGeometry";
import type { PresentationSlide } from "./presentationPlan";

/** Overview and full-canvas slides thumbnail the whole visible scene; a frame slide thumbnails just its own structural content. */
export function resolveSlideThumbnailElements(
  elements: readonly NonDeletedExcalidrawElement[],
  slide: Pick<PresentationSlide, "source" | "frameId">,
): readonly NonDeletedExcalidrawElement[] {
  if (slide.source === "frame" && slide.frameId) {
    return resolveExportSelection(elements, { [slide.frameId]: true }) as readonly NonDeletedExcalidrawElement[];
  }
  return elements;
}

/** Returns `null` for a slide with no renderable content — the caller shows a safe fallback rather than a broken image, and a single failed thumbnail never blocks the rest of the setup panel or presentation itself. */
export async function renderPresentationSlideThumbnail(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  slide: Pick<PresentationSlide, "source" | "frameId">,
): Promise<string | null> {
  const scoped = resolveSlideThumbnailElements(elements, slide);
  return renderWhiteboardThumbnail(scoped, appState, files);
}
