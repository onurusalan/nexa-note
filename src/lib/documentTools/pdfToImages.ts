import { invoke } from "@tauri-apps/api/core";
import { loadPdfjs } from "../pdf/loadPdfjs";
import type { DocumentToolOutput } from "./jobTypes";

export type ImageFormat = "png" | "jpeg";

export interface RenderPagesOptions {
  scale: number;
  format: ImageFormat;
  jpegQuality: number;
  /** Called after each page finishes rendering, for progress feedback. */
  onPageDone?: (pagesDone: number, totalPages: number) => void;
  /** Polled between pages; returning true stops before the next page starts. */
  isCancelled?: () => boolean;
}

function canvasToBytes(canvas: HTMLCanvasElement, format: ImageFormat, quality: number): Promise<Uint8Array> {
  const mimeType = format === "png" ? "image/png" : "image/jpeg";
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not encode page image"));
          return;
        }
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
      },
      mimeType,
      format === "jpeg" ? quality : undefined,
    );
  });
}

/**
 * Renders `pageNumbers` (1-indexed) of a PDF.js document to images,
 * sequentially — never all at once — so memory stays bounded regardless
 * of how many pages are requested. Each page gets its own offscreen
 * canvas, released as soon as that page's bytes are extracted.
 */
export async function renderPdfPagesToImages(
  url: string,
  pageNumbers: number[],
  options: RenderPagesOptions,
): Promise<{ fileName: string; bytes: Uint8Array }[]> {
  const pdfjsLib = await loadPdfjs();
  const loadingTask = pdfjsLib.getDocument({ url });
  const doc = await loadingTask.promise;
  const ext = options.format === "png" ? "png" : "jpg";
  const padWidth = String(Math.max(...pageNumbers, 1)).length;
  const results: { fileName: string; bytes: Uint8Array }[] = [];

  try {
    for (let i = 0; i < pageNumbers.length; i++) {
      if (options.isCancelled?.()) break;
      const pageNumber = pageNumbers[i];
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: options.scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not create a rendering context");
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const bytes = await canvasToBytes(canvas, options.format, options.jpegQuality);
      const paddedPage = String(pageNumber).padStart(padWidth, "0");
      results.push({ fileName: `page-${paddedPage}.${ext}`, bytes });
      canvas.width = 0;
      canvas.height = 0;
      options.onPageDone?.(i + 1, pageNumbers.length);
    }
  } finally {
    void loadingTask.destroy();
  }

  return results;
}

export async function savePdfToImagesOutputs(
  files: { fileName: string; bytes: Uint8Array }[],
): Promise<DocumentToolOutput[]> {
  return invoke<DocumentToolOutput[]>("save_document_tool_outputs", {
    files: files.map((f) => ({ fileName: f.fileName, bytes: Array.from(f.bytes) })),
  });
}
