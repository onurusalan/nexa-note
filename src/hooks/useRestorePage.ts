import { useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { useFeedbackStore } from "../state/feedbackStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";

export interface UseRestorePageResult {
  restorePage: (pageId: string) => Promise<Page | undefined>;
  isRestoring: boolean;
  error: string | null;
}

/**
 * Wraps `PageRepository.restorePage`, which already implements the Phase
 * 1A restore policy (restore the trashed subtree together; fall back to
 * root if the original parent is unavailable/still trashed). On success,
 * bumps `treeVersion`, `favoritesVersion`, `recentVersion`, `trashVersion`,
 * `currentPageVersion`. Guards duplicate submissions with a ref.
 */
export function useRestorePage(): UseRestorePageResult {
  const repository = usePageRepository();
  const bumpTreeVersion = useDataVersionStore((s) => s.bumpTreeVersion);
  const bumpFavoritesVersion = useDataVersionStore((s) => s.bumpFavoritesVersion);
  const bumpRecentVersion = useDataVersionStore((s) => s.bumpRecentVersion);
  const bumpTrashVersion = useDataVersionStore((s) => s.bumpTrashVersion);
  const bumpCurrentPageVersion = useDataVersionStore((s) => s.bumpCurrentPageVersion);
  const [isRestoring, setIsRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function restorePage(pageId: string): Promise<Page | undefined> {
    if (inFlightRef.current) return undefined;
    inFlightRef.current = true;
    setIsRestoring(true);
    setError(null);

    try {
      const page = await repository.restorePage(pageId);
      bumpTreeVersion();
      bumpFavoritesVersion();
      bumpRecentVersion();
      bumpTrashVersion();
      bumpCurrentPageVersion();
      useFeedbackStore.getState().pushFeedback("success", "Restored from Trash.");
      return page;
    } catch (restoreError) {
      logDevError("useRestorePage", restoreError);
      const message = toUserMessage(restoreError);
      setError(message);
      useFeedbackStore.getState().pushFeedback("error", message);
      return undefined;
    } finally {
      inFlightRef.current = false;
      setIsRestoring(false);
    }
  }

  return { restorePage, isRestoring, error };
}
