import { useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { useFeedbackStore } from "../state/feedbackStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";

export interface UseTrashPageResult {
  trashPage: (pageId: string) => Promise<boolean>;
  isTrashing: boolean;
  error: string | null;
}

/**
 * Wraps `PageRepository.movePageToTrash` (a reversible cascade soft-delete
 * — see docs/PHASE_1_PLAN.md "Trash and Restore Policy"). On success,
 * bumps every counter Trash affects: `treeVersion`, `favoritesVersion`,
 * `recentVersion`, `trashVersion`, `currentPageVersion`. Guards duplicate
 * submissions with a ref.
 */
export function useTrashPage(): UseTrashPageResult {
  const repository = usePageRepository();
  const bumpTreeVersion = useDataVersionStore((s) => s.bumpTreeVersion);
  const bumpFavoritesVersion = useDataVersionStore((s) => s.bumpFavoritesVersion);
  const bumpRecentVersion = useDataVersionStore((s) => s.bumpRecentVersion);
  const bumpTrashVersion = useDataVersionStore((s) => s.bumpTrashVersion);
  const bumpCurrentPageVersion = useDataVersionStore((s) => s.bumpCurrentPageVersion);
  const [isTrashing, setIsTrashing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function trashPage(pageId: string): Promise<boolean> {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setIsTrashing(true);
    setError(null);

    try {
      await repository.movePageToTrash(pageId);
      bumpTreeVersion();
      bumpFavoritesVersion();
      bumpRecentVersion();
      bumpTrashVersion();
      bumpCurrentPageVersion();
      useFeedbackStore.getState().pushFeedback("success", "Moved to Trash.");
      return true;
    } catch (trashError) {
      logDevError("useTrashPage", trashError);
      const message = toUserMessage(trashError);
      setError(message);
      useFeedbackStore.getState().pushFeedback("error", message);
      return false;
    } finally {
      inFlightRef.current = false;
      setIsTrashing(false);
    }
  }

  return { trashPage, isTrashing, error };
}
