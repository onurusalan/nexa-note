import { exportToBlob, exportToSvg } from "@excalidraw/excalidraw";
import type { AppState, BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { triggerDownload } from "./whiteboardExportImport";
import {
  EXPORT_PADDING_PX,
  estimateExportDimensions,
  generateExportFilename,
  resolveExportBackground,
  resolveExportSelection,
  sanitizeSvgString,
  stripInternalLinksForExport,
  validateExportDimensions,
  type ExportOptions,
} from "./whiteboardExportGeometry";

export type {
  ExportBackground,
  ExportFormat,
  ExportOptions,
  ExportPadding,
  ExportScale,
  ExportScope,
} from "./whiteboardExportGeometry";

/**
 * Phase 11 — the professional whiteboard export renderer. Extends the
 * existing one-click export (`whiteboardExportImport.ts`'s
 * `exportWhiteboardAsPng`/`exportWhiteboardAsSvg`, still used by the
 * toolbar's quick-export buttons) rather than replacing it: this
 * module reuses the exact same `triggerDownload` helper and
 * Excalidraw's own `exportToBlob`/`exportToSvg` — never a second
 * export/bounds engine. Imports `@excalidraw/excalidraw` at module
 * scope, so — like every other Excalidraw-dependent module in this
 * codebase — it must only ever be reached via a dynamic `import()`
 * from an eagerly-loaded file, never a static import (see
 * docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading"). The options/
 * geometry logic the export *dialog* needs synchronously lives in the
 * Excalidraw-free `whiteboardExportGeometry.ts` instead. See
 * docs/WHITEBOARD_EXPORT.md.
 */

// ---- Local image resolution (SVG only — PNG rasterizes, no text leak) ----

/**
 * Re-resolves every local image's `dataURL` to a real, self-contained
 * `data:` URI before SVG export. Live whiteboard files are loaded via
 * `resolveAttachmentDisplayUrl` (see `whiteboardImages.ts`) as a Tauri
 * `asset:`/`https://asset.localhost` URL for efficient in-app
 * rendering — safe to leave in the live canvas (same-origin to the
 * WebView), but Excalidraw's SVG exporter embeds a file's `dataURL`
 * verbatim into an `<image href="...">` attribute, which would leak
 * that internal asset URL (and thus the app's local file layout) into
 * a file the user might share. PNG export never has this problem —
 * it rasterizes to pixels, so no URL text ever reaches the output.
 * Missing/failed fetches are dropped (not left leaking the internal
 * URL) — the image renders as absent in the export rather than
 * failing the whole export or leaking a path.
 */
export async function resolveFilesForSafeSvgExport(files: BinaryFiles): Promise<BinaryFiles> {
  const entries = await Promise.all(
    Object.entries(files).map(async ([fileId, file]) => {
      if (!file || file.dataURL.startsWith("data:")) return [fileId, file] as const;
      try {
        const response = await fetch(file.dataURL);
        if (!response.ok) return [fileId, null] as const;
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("file read failed"));
          reader.readAsDataURL(blob);
        });
        return [fileId, { ...file, dataURL: dataUrl as BinaryFileData["dataURL"] }] as const;
      } catch {
        return [fileId, null] as const;
      }
    }),
  );
  const result: BinaryFiles = {};
  for (const [fileId, file] of entries) {
    if (file) result[fileId] = file;
  }
  return result;
}

// ---- Orchestration ----

export interface ExportResult {
  status: "success" | "empty" | "blocked" | "error";
  message?: string;
}

/**
 * Renders and downloads a whiteboard export per `options`. Takes a
 * single stable input snapshot (`elements`/`appState`/`files`, all
 * read once by the caller before this runs) — never re-reads the live
 * scene mid-export, so a concurrent edit can't produce an
 * inconsistent output. Never mutates any of its inputs.
 */
export async function performWhiteboardExport(
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  title: string,
  options: ExportOptions,
  selectedElementIds: Readonly<Record<string, boolean>> = {},
): Promise<ExportResult> {
  const scopedElements =
    options.scope === "selection"
      ? (resolveExportSelection(elements as never, selectedElementIds) as unknown as readonly NonDeletedExcalidrawElement[])
      : elements;
  if (scopedElements.length === 0) {
    return {
      status: "empty",
      message: options.scope === "selection" ? "Nothing exportable is selected." : "This board has nothing to export yet.",
    };
  }
  const estimate = estimateExportDimensions(scopedElements, options.padding, options.scale);
  const { safety, message } = validateExportDimensions(estimate);
  if (safety === "block") {
    return { status: "blocked", message: message ?? "This export is too large." };
  }

  const { exportBackground, viewBackgroundColor } = resolveExportBackground(
    options.background,
    appState.viewBackgroundColor,
  );
  const exportElements = stripInternalLinksForExport(scopedElements) as unknown as readonly NonDeletedExcalidrawElement[];
  const paddingPx = EXPORT_PADDING_PX[options.padding];

  try {
    if (options.format === "png") {
      const blob = await exportToBlob({
        elements: exportElements,
        appState: { ...appState, exportBackground, viewBackgroundColor },
        files,
        mimeType: "image/png",
        exportPadding: paddingPx,
        getDimensions: (width: number, height: number) => ({
          width: Math.round(width * options.scale),
          height: Math.round(height * options.scale),
          scale: options.scale,
        }),
      });
      triggerDownload(blob, generateExportFilename(title, "png"));
      return { status: "success" };
    }

    const safeFiles = await resolveFilesForSafeSvgExport(files);
    const svgElement = await exportToSvg({
      elements: exportElements,
      appState: { ...appState, exportBackground, viewBackgroundColor, exportScale: options.scale },
      files: safeFiles,
      exportPadding: paddingPx,
    });
    const rawSvgString = new XMLSerializer().serializeToString(svgElement);
    const svgString = sanitizeSvgString(rawSvgString);
    const blob = new Blob([svgString], { type: "image/svg+xml" });
    triggerDownload(blob, generateExportFilename(title, "svg"));
    return { status: "success" };
  } catch {
    return { status: "error", message: "Export failed. The whiteboard itself hasn't been changed." };
  }
}
