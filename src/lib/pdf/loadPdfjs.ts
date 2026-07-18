import type * as PdfjsModule from "pdfjs-dist";

let pdfjsPromise: Promise<typeof PdfjsModule> | null = null;

/**
 * Lazily loads PDF.js (and configures its local worker — see
 * `pdfWorker.ts`) only the first time a PDF block actually needs it, not
 * on ordinary application/editor startup. `pdfjs-dist` is a substantial
 * dependency (canvas rendering, its own worker bundle); most pages never
 * contain a PDF block, so eagerly importing it from `blockNoteSchema.ts`
 * would cost every page load, and — a second, separate reason found while
 * implementing this — `pdfjs-dist`'s canvas module also touches
 * browser-only globals (`DOMMatrix`) unconditionally at import time,
 * which breaks any Vitest/jsdom test importing the schema even for
 * completely unrelated blocks. A dynamic `import()` here means the module
 * is only evaluated inside a real browser/WKWebView, when a `usePdfDocument`
 * call actually needs it. The result is cached (one load per app session)
 * regardless of how many PDF blocks subsequently mount.
 */
export function loadPdfjs(): Promise<typeof PdfjsModule> {
  pdfjsPromise ??= import("./pdfWorker").then((mod) => mod.pdfjsLib);
  return pdfjsPromise;
}
