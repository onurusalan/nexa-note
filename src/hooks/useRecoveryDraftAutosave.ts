import { useCallback, useEffect, useRef } from "react";
import { useRecoveryRepository } from "../app/RepositoryContext";
import { createAutosaveController } from "../lib/autosaveController";
import { serializeBlocks } from "../lib/pageContentCodec";
import { getEditorSessionId } from "../lib/editorSession";
import { logDevError } from "../lib/errorMessages";
import type { EditorBlock } from "../domain/pageContent";

/**
 * 1500ms: faster than the 600ms canonical-save debounce would suggest is
 * needed, but recovery drafts are meant to capture "what the user was
 * looking at" even if the app is killed mid-typing-burst — a slightly
 * shorter window than canonical save's own settle time would only ever
 * write a draft the canonical save is about to make redundant anyway (the
 * canonical save's own successful completion deletes this session's
 * draft server-side — see `save_page_content_versioned` in
 * `src-tauri/src/db.rs`). See docs/BACKUP_AND_RECOVERY.md "Recovery Draft
 * Write Policy" for the chosen value.
 */
export const RECOVERY_DRAFT_DEBOUNCE_MS = 1500;

/**
 * Writes a lightweight, single-row-per-page recovery draft on a faster,
 * independent debounce from canonical autosave — see
 * `usePageContentAutosave`. Does not surface a status to the UI (the
 * canonical autosave indicator is the one the user sees); a failure here
 * is logged but never blocks or reports failure through the visible
 * editor status, since a recovery draft is a best-effort safety net, not
 * the primary persistence path.
 *
 * Does not write during read-only history/recovery preview — callers
 * simply don't mount this hook (or don't call `notifyChange`) while
 * previewing, matching docs/BACKUP_AND_RECOVERY.md "Recovery Preview
 * ... must not create a recovery draft".
 */
export function useRecoveryDraftAutosave(
  pageId: string,
  title: string,
  initialBlocks: EditorBlock[],
): { notifyChange: (blocks: EditorBlock[]) => void } {
  const recoveryRepository = useRecoveryRepository();
  const titleRef = useRef(title);
  titleRef.current = title;
  const controllerRef = useRef<ReturnType<typeof createAutosaveController<EditorBlock[]>> | null>(
    null,
  );

  useEffect(() => {
    const controller = createAutosaveController<EditorBlock[]>({
      debounceMs: RECOVERY_DRAFT_DEBOUNCE_MS,
      initialValue: initialBlocks,
      serialize: serializeBlocks,
      save: async (blocks) => {
        try {
          await recoveryRepository.upsertDraft({
            pageId,
            title: titleRef.current,
            blocks,
            editorSessionId: getEditorSessionId(),
            baseSavedHash: null,
          });
        } catch (error) {
          logDevError("useRecoveryDraftAutosave", error);
          // Best-effort: do not rethrow — a failed draft write must never
          // surface as an editor-facing save error.
        }
      },
      onStatusChange: () => {
        // No UI surface for draft-write status; canonical autosave status
        // is what the user sees.
      },
    });
    controllerRef.current = controller;

    return () => {
      controller.flush();
      controller.dispose();
      controllerRef.current = null;
    };
    // initialBlocks is intentionally excluded — same rationale as
    // usePageContentAutosave: it's the hydration baseline, read once.
  }, [recoveryRepository, pageId]);

  const notifyChange = useCallback((blocks: EditorBlock[]) => {
    controllerRef.current?.notifyChange(blocks);
  }, []);

  return { notifyChange };
}
