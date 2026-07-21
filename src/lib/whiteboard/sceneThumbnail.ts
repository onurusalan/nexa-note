/**
 * Phase 9 — renders a real PNG thumbnail from a scene's serialized
 * `sceneJson` string (a template's or a whiteboard's) rather than a
 * live Excalidraw editor's in-memory state — the case
 * `whiteboardThumbnail.ts`'s `renderWhiteboardThumbnail()` doesn't
 * cover, since that one only ever reads `getSceneElements()`/
 * `getAppState()`/`getFiles()` from an already-mounted, already-open
 * editor. Reuses the exact same two Excalidraw primitives everything
 * else in this codebase already relies on for the equivalent problem:
 * `loadFromBlob()` (the same validated, defensive scene
 * parse/normalize `whiteboardExportImport.ts`'s file-import flow
 * already uses — never a hand-rolled parallel JSON schema check) and
 * `exportToBlob()` (the same rendering call `whiteboardThumbnail.ts`
 * already uses). See docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 *
 * Imports Excalidraw at module scope, so — exactly like
 * `whiteboardThumbnail.ts` and `whiteboardExportImport.ts` — this
 * module must only ever be reached via a dynamic `await import(...)`,
 * never a static top-level import, from any eagerly-loaded file (see
 * docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading").
 *
 * Phase 13: the actual `exportToBlob` rendering call and blob→data-URL
 * conversion are no longer duplicated here — both are delegated to
 * `whiteboardThumbnail.ts`'s `renderWhiteboardThumbnail`/`blobToDataUrl`,
 * the same two-line PNG-encoding step every whiteboard thumbnail in
 * this app ultimately goes through, so a future change to how a
 * thumbnail is rendered only has one place to change.
 */

import { loadFromBlob } from "@excalidraw/excalidraw";
import { GALLERY_THUMBNAIL_MAX_DIMENSION } from "./thumbnailConstants";
import { renderWhiteboardThumbnail } from "./whiteboardThumbnail";

export { GALLERY_THUMBNAIL_MAX_DIMENSION, PREVIEW_THUMBNAIL_MAX_DIMENSION } from "./thumbnailConstants";

/**
 * Returns `null` for an empty or genuinely invalid scene — a
 * corrupt/unparseable `sceneJson` (a hand-edited or malformed
 * user-template row) must never crash the caller; it's the same
 * "safe fallback, not a thrown exception" contract
 * `importWhiteboardFile()` already established for the same
 * `loadFromBlob()` call.
 */
export async function renderSceneThumbnailFromJson(
  sceneJson: string,
  maxDimension = GALLERY_THUMBNAIL_MAX_DIMENSION,
): Promise<string | null> {
  try {
    const blob = new Blob([sceneJson], { type: "application/json" });
    const restored = await loadFromBlob(blob, null, null);
    if (!Array.isArray(restored.elements) || restored.elements.length === 0) return null;
    return await renderWhiteboardThumbnail(restored.elements, restored.appState, restored.files ?? {}, maxDimension);
  } catch {
    return null;
  }
}
