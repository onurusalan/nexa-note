import { exportToBlob } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/**
 * A small, locally-rendered PNG preview of a whiteboard's current scene
 * — see `src/db/migrations/0009_whiteboard_thumbnails.ts` and
 * docs/WHITEBOARD_ARCHITECTURE.md "Thumbnails". Imports Excalidraw's own
 * `exportToBlob` at module scope, exactly like
 * `src/lib/whiteboard/whiteboardExportImport.ts` — so this module must
 * only ever be reached via a dynamic `await import(...)`, never a static
 * top-level import, from any eagerly-loaded file (see
 * docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading").
 */
export const THUMBNAIL_MAX_DIMENSION = 320;

/** Shared by `sceneThumbnail.ts` (Phase 9) rather than duplicated — both ultimately render the same `exportToBlob` PNG, just from a live API snapshot vs. a parsed `sceneJson` string. */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("failed to read thumbnail blob"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Returns `null` for an empty scene — an untouched whiteboard should
 * keep showing the home screen's fixed icon, not a blank/white
 * thumbnail. `appState` accepts the same permissive
 * `Partial<Omit<AppState, "offsetTop" | "offsetLeft">>` shape
 * `exportToBlob` itself declares (not a full `AppState`) — a live
 * `api.getAppState()` snapshot satisfies it, and so does
 * `sceneThumbnail.ts`'s `loadFromBlob`-restored `RestoredAppState`,
 * which is missing viewport-only fields (`width`/`height`/offsets)
 * that have no meaning for a scene that was never actually mounted.
 */
export async function renderWhiteboardThumbnail(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: Partial<Omit<AppState, "offsetTop" | "offsetLeft">>,
  files: BinaryFiles,
  maxDimension: number = THUMBNAIL_MAX_DIMENSION,
): Promise<string | null> {
  if (elements.length === 0) return null;
  const blob = await exportToBlob({
    elements,
    appState,
    files,
    mimeType: "image/png",
    maxWidthOrHeight: maxDimension,
  });
  return blobToDataUrl(blob);
}
