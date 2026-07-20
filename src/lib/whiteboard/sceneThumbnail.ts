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
 */

import { exportToBlob, loadFromBlob } from "@excalidraw/excalidraw";
import { GALLERY_THUMBNAIL_MAX_DIMENSION } from "./thumbnailConstants";

export { GALLERY_THUMBNAIL_MAX_DIMENSION, PREVIEW_THUMBNAIL_MAX_DIMENSION } from "./thumbnailConstants";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("failed to read thumbnail blob"));
    reader.readAsDataURL(blob);
  });
}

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
    const pngBlob = await exportToBlob({
      elements: restored.elements,
      appState: restored.appState,
      files: restored.files ?? {},
      mimeType: "image/png",
      maxWidthOrHeight: maxDimension,
    });
    return blobToDataUrl(pngBlob);
  } catch {
    return null;
  }
}
