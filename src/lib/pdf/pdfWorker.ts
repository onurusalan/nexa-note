import * as pdfjsLib from "pdfjs-dist";
// Vite's `?url` suffix bundles this file as a standalone asset and gives
// back its final, same-origin build URL — no CDN, no remote fetch. This is
// the officially documented way to configure PDF.js's worker under Vite
// (see docs/PDF_ARCHITECTURE.md "PDF.js Worker Configuration"). The exact
// same import works in `npm run dev` (Vite dev server), `npm run build`
// (production bundle, hashed filename), and inside the packaged Tauri app
// (the built `dist/` output, served from the app's own origin) — no
// environment-specific branching needed.
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjsLib };
