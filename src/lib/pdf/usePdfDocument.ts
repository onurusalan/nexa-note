import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfjs } from "./loadPdfjs";

export type PdfDocumentState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "password-required"; incorrect: boolean }
  | { status: "loaded"; doc: PDFDocumentProxy; numPages: number; title: string | null }
  | { status: "error"; message: string };

/**
 * Owns a PDF.js document session for one resolved attachment URL: loading,
 * password prompts (in-memory only — see below), metadata, and cleanup.
 * Shared by the PDF block's card mode (needs only `numPages`) and its
 * embedded viewer (also renders pages from the same `doc`), so a document
 * is opened exactly once per URL regardless of which mode is active — see
 * docs/PDF_ARCHITECTURE.md "Viewer Architecture".
 *
 * PDF.js itself is loaded lazily (`loadPdfjs()` — see that module) the
 * first time this hook actually needs it, not at editor/schema import
 * time. The document is then fetched via the browser's own `fetch()`
 * against the Tauri asset-protocol URL produced by
 * `resolveAttachmentDisplayUrl` (`convertFileSrc`) — no separate Rust
 * command, no bytes round-tripped through IPC a second time after import.
 */
export function usePdfDocument(url: string | null): {
  state: PdfDocumentState;
  submitPassword: (password: string) => void;
  cancelPassword: () => void;
} {
  const [state, setState] = useState<PdfDocumentState>({ status: "idle" });
  const taskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const passwordCallbackRef = useRef<((password: string) => void) | null>(null);

  useEffect(() => {
    if (!url) {
      setState({ status: "idle" });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });

    void loadPdfjs().then((pdfjsLib) => {
      if (cancelled) return;

      const task = pdfjsLib.getDocument({ url });
      taskRef.current = task;

      // PDF.js's own password-prompt contract: `onPassword` is invoked
      // with a callback to resupply a password (retry) and a `reason`
      // code distinguishing "never tried yet" from "the last attempt was
      // wrong". The password itself never leaves this closure — it isn't
      // stored in React state, isn't logged, and is handed directly back
      // to PDF.js.
      task.onPassword = (updatePassword: (password: string) => void, reason: number) => {
        if (cancelled) return;
        passwordCallbackRef.current = updatePassword;
        setState({
          status: "password-required",
          incorrect: reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD,
        });
      };

      task.promise
        .then(async (doc) => {
          if (cancelled) return;
          let title: string | null = null;
          try {
            const meta = await doc.getMetadata();
            const info = meta.info as { Title?: unknown } | undefined;
            title =
              typeof info?.Title === "string" && info.Title.trim().length > 0 ? info.Title : null;
          } catch {
            title = null;
          }
          if (cancelled) return;
          setState({ status: "loaded", doc, numPages: doc.numPages, title });
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setState({
            status: "error",
            message: error instanceof Error ? error.message : "PDF could not be loaded",
          });
        });
    });

    return () => {
      cancelled = true;
      passwordCallbackRef.current = null;
      void taskRef.current?.destroy();
      taskRef.current = null;
    };
  }, [url]);

  const submitPassword = useCallback((password: string) => {
    passwordCallbackRef.current?.(password);
  }, []);

  const cancelPassword = useCallback(() => {
    void taskRef.current?.destroy();
    setState({ status: "idle" });
  }, []);

  return { state, submitPassword, cancelPassword };
}
