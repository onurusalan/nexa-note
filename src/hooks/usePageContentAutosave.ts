import { useCallback, useEffect, useRef, useState } from "react";
import { useVersionRepository } from "../app/RepositoryContext";
import { createAutosaveController, type AutosaveStatus } from "../lib/autosaveController";
import { extractPlainText, serializeBlocks } from "../lib/pageContentCodec";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import { getEditorSessionId } from "../lib/editorSession";
import { PAGE_CONTENT_SCHEMA_VERSION } from "../domain/page";
import type { EditorBlock } from "../domain/pageContent";

/**
 * 600ms: comfortably past a normal inter-keystroke gap (so a fast typist
 * never triggers a save mid-word) while still saving well within the
 * "still feels immediate" range once the user pauses. Chosen from the
 * 500-800ms range; see docs/EDITOR_ARCHITECTURE.md "Debounced Autosave".
 */
export const AUTOSAVE_DEBOUNCE_MS = 600;

export interface UsePageContentAutosaveResult {
  status: AutosaveStatus;
  errorMessage: string | null;
  /** Call from the editor's `onChange`. Safe to call at any rate — debouncing and dedup happen internally. */
  notifyChange: (blocks: EditorBlock[]) => void;
  /** Best-effort immediate save of whatever was last passed to `notifyChange`. Call before navigating away from the page. */
  flush: () => void;
}

/**
 * One autosave controller per mounted page, recreated whenever `pageId`
 * changes (a new page identity is a new lifecycle boundary — see
 * docs/EDITOR_ARCHITECTURE.md "Editor Lifecycle"). `initialBlocks` is only
 * read at creation time (the content this page's editor was just hydrated
 * with) — it seeds the "already saved" baseline so hydration itself can
 * never trigger a save, including under React StrictMode's double-invoked
 * effects (the second mount's controller starts from the same baseline and
 * a flush from the first mount's cleanup is therefore a no-op).
 *
 * On page-identity change or unmount, the outgoing controller is flushed
 * (fire-and-forget) before being disposed, so a pending debounced edit for
 * the page being left is not silently dropped in the common case. This is
 * a best-effort measure, not a guarantee — see docs/EDITOR_ARCHITECTURE.md
 * "Navigation and Unsaved Content" for the honestly-documented remaining
 * data-loss window (an in-flight `flush` racing an abrupt app-close cannot
 * be awaited from a synchronous unmount).
 */
export function usePageContentAutosave(
  pageId: string,
  initialBlocks: EditorBlock[],
): UsePageContentAutosaveResult {
  const versionRepository = useVersionRepository();
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const controllerRef = useRef<ReturnType<typeof createAutosaveController<EditorBlock[]>> | null>(
    null,
  );

  useEffect(() => {
    const controller = createAutosaveController<EditorBlock[]>({
      debounceMs: AUTOSAVE_DEBOUNCE_MS,
      initialValue: initialBlocks,
      serialize: serializeBlocks,
      save: async (blocks) => {
        try {
          // Phase C: canonical save now goes through the versioned atomic
          // command (`save_page_content_versioned`), which may also
          // insert an automatic version snapshot and clears this editor
          // session's recovery draft — see docs/VERSION_HISTORY_ARCHITECTURE.md
          // "Atomic Save Architecture". The debounce/dedup/concurrency
          // machinery above is unchanged; only the underlying save call
          // moved.
          await versionRepository.savePageContentVersioned({
            pageId,
            contentJson: serializeBlocks(blocks),
            contentSchemaVersion: PAGE_CONTENT_SCHEMA_VERSION,
            plainText: extractPlainText(blocks),
            editorSessionId: getEditorSessionId(),
          });
        } catch (error) {
          logDevError("usePageContentAutosave", error);
          throw new Error(toUserMessage(error));
        }
      },
      onStatusChange: (nextStatus, message) => {
        setStatus(nextStatus);
        setErrorMessage(message);
      },
    });
    controllerRef.current = controller;
    setStatus("idle");
    setErrorMessage(null);

    return () => {
      controller.flush();
      controller.dispose();
      controllerRef.current = null;
    };
    // initialBlocks is intentionally excluded: it's read once, as the
    // hydration baseline for this pageId's controller, not on every render.
  }, [versionRepository, pageId]);

  const notifyChange = useCallback((blocks: EditorBlock[]) => {
    controllerRef.current?.notifyChange(blocks);
  }, []);

  const flush = useCallback(() => {
    controllerRef.current?.flush();
  }, []);

  return { status, errorMessage, notifyChange, flush };
}
