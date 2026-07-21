import { exportToBlob, exportToSvg, loadFromBlob, serializeAsJSON } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/**
 * Offline whiteboard export/import — every function here operates only
 * on in-memory data already present in the open canvas (or a
 * user-selected local file); nothing fetches a remote resource, no
 * Tauri capability is used. Downloads use the standard HTML `<a
 * download>` mechanism (same zero-capability approach the rest of this
 * app never needed a `dialog`/`fs` permission for either — see
 * docs/SECURITY.md), and file selection uses a plain `<input
 * type="file">`, exactly like every other local import in this app
 * (attachments, audio). See docs/WHITEBOARD_ARCHITECTURE.md
 * "Export/Import".
 */

/** A generous but real bound — rejects a clearly-corrupt-or-hostile file before ever handing it to the JSON parser. */
const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

/** Exported for reuse by `whiteboardExport.ts` (Phase 11's richer export dialog) — the same download mechanism, not a second one. */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revoked on a delay, not immediately — some browsers/WebKit builds
  // cancel the download if the object URL is revoked synchronously
  // after `click()`.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Exports the current scene as a native `.excalidraw` JSON file — re-importable by this app or real Excalidraw. */
export function exportWhiteboardAsExcalidrawFile(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  title: string,
): void {
  const json = serializeAsJSON(elements, appState, files, "local");
  const blob = new Blob([json], { type: "application/json" });
  triggerDownload(blob, `${sanitizeFilename(title)}.excalidraw`);
}

export async function exportWhiteboardAsPng(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  title: string,
): Promise<void> {
  const blob = await exportToBlob({ elements, appState, files, mimeType: "image/png" });
  triggerDownload(blob, `${sanitizeFilename(title)}.png`);
}

export async function exportWhiteboardAsSvg(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  title: string,
): Promise<void> {
  const svgElement = await exportToSvg({ elements, appState, files });
  const svgString = new XMLSerializer().serializeToString(svgElement);
  const blob = new Blob([svgString], { type: "image/svg+xml" });
  triggerDownload(blob, `${sanitizeFilename(title)}.svg`);
}

/**
 * Downloads an already-serialized scene (e.g. a saved template's own
 * `scene_json`, or a whiteboard's) directly as a `.excalidraw` file —
 * no live Excalidraw canvas/API required, since the string is already
 * in the exact format `exportWhiteboardAsExcalidrawFile` itself
 * produces via `serializeAsJSON`. Used by the template manager, where
 * there's no open canvas to read `elements`/`appState`/`files` from.
 */
export function exportSceneJsonAsExcalidrawFile(sceneJson: string, title: string): void {
  const blob = new Blob([sceneJson], { type: "application/json" });
  triggerDownload(blob, `${sanitizeFilename(title)}.excalidraw`);
}

/** Exported for reuse by `whiteboardExport.ts` — the same filename-safety rules, not a second implementation. */
export function sanitizeFilename(title: string): string {
  const trimmed = title.trim() || "whiteboard";
  return trimmed.replace(/[/\\?%*:|"<>]/g, "-").slice(0, 120);
}

export type ImportedScene = {
  elements: readonly NonDeletedExcalidrawElement[];
  appState: Partial<AppState>;
  files: BinaryFiles;
};

export type ImportResult =
  | { status: "success"; scene: ImportedScene }
  | { status: "too_large" }
  | { status: "invalid" };

/**
 * Parses a user-selected local file into a scene Excalidraw can load.
 * Delegates the actual schema validation/normalization to Excalidraw's
 * own `loadFromBlob` (the same function real Excalidraw uses for its
 * own file-open flow) rather than hand-rolling a parallel JSON schema
 * check — `loadFromBlob` already defensively restores/normalizes
 * elements and app state, and throws on genuinely unparseable input,
 * which is caught here and reported as a safe, typed result rather than
 * an uncaught exception.
 */
export async function importWhiteboardFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return { status: "too_large" };
  }
  try {
    const restored = await loadFromBlob(file, null, null);
    if (!Array.isArray(restored.elements)) {
      return { status: "invalid" };
    }
    return {
      status: "success",
      scene: {
        elements: restored.elements as readonly NonDeletedExcalidrawElement[],
        appState: restored.appState,
        files: restored.files ?? {},
      },
    };
  } catch {
    return { status: "invalid" };
  }
}
