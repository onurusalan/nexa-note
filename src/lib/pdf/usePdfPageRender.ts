import { useEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface PageRenderResult {
  status: "idle" | "rendering" | "rendered" | "error";
  /** CSS pixel size of the rendered page at the current scale/rotation (before device-pixel-ratio scaling). */
  width: number;
  height: number;
}

function isCancelledRenderError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "RenderingCancelledException"
  );
}

/**
 * Renders one PDF page onto `canvasRef` at the given `scale`/`rotation`,
 * canceling any in-flight render whenever the target page/scale/rotation
 * changes (or the component unmounts) so a stale render task can never
 * overwrite a newer one — see docs/PDF_ARCHITECTURE.md "Render Quality
 * and Large PDFs". The canvas's backing-store size is scaled by
 * `devicePixelRatio` while its CSS size stays at the viewport's logical
 * size, so rendering stays sharp on high-DPI displays without visually
 * growing the page.
 */
export function usePdfPageRender(
  doc: PDFDocumentProxy | null,
  pageNumber: number,
  scale: number,
  rotation: number,
  canvasRef: RefObject<HTMLCanvasElement | null>,
): PageRenderResult {
  const [result, setResult] = useState<PageRenderResult>({ status: "idle", width: 0, height: 0 });
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    setResult((r) => ({ ...r, status: "rendering" }));
    renderTaskRef.current?.cancel();

    void doc.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const viewport = page.getViewport({ scale, rotation });
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.ceil(viewport.width * dpr);
      canvas.height = Math.ceil(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const task = page.render({
        canvas,
        canvasContext: ctx,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });
      renderTaskRef.current = task;
      task.promise
        .then(() => {
          if (cancelled) return;
          setResult({ status: "rendered", width: viewport.width, height: viewport.height });
        })
        .catch((error: unknown) => {
          if (cancelled || isCancelledRenderError(error)) return;
          setResult((r) => ({ ...r, status: "error" }));
        });
    });

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
    // `canvasRef` is intentionally excluded from deps — a stable ref object, not reactive state.
  }, [doc, pageNumber, scale, rotation]);

  return result;
}
