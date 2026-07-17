import { useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { useFeedbackStore } from "../state/feedbackStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";

export interface UseRenamePageResult {
  renamePage: (pageId: string, title: string) => Promise<Page | undefined>;
  isRenaming: boolean;
  error: string | null;
  clearError: () => void;
}

/**
 * Wraps `PageRepository.renamePage`. On success, bumps `treeVersion`
 * (sidebar tree), `favoritesVersion` (title shown there too),
 * `recentVersion` (ditto), and `currentPageVersion` (so `usePage` picks up
 * the new title for the page being viewed) — matching the mutation→refresh
 * mapping in docs/ARCHITECTURE.md. Guards duplicate submissions with a ref.
 */
export function useRenamePage(): UseRenamePageResult {
  const repository = usePageRepository();
  const bumpTreeVersion = useDataVersionStore((s) => s.bumpTreeVersion);
  const bumpFavoritesVersion = useDataVersionStore((s) => s.bumpFavoritesVersion);
  const bumpRecentVersion = useDataVersionStore((s) => s.bumpRecentVersion);
  const bumpCurrentPageVersion = useDataVersionStore((s) => s.bumpCurrentPageVersion);
  const [isRenaming, setIsRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function renamePage(pageId: string, title: string): Promise<Page | undefined> {
    if (inFlightRef.current) return undefined;
    inFlightRef.current = true;
    setIsRenaming(true);
    setError(null);

    try {
      const page = await repository.renamePage({ pageId, title });
      bumpTreeVersion();
      bumpFavoritesVersion();
      bumpRecentVersion();
      bumpCurrentPageVersion();
      useFeedbackStore.getState().pushFeedback("success", `Renamed to "${page.title}".`);
      return page;
    } catch (renameError) {
      logDevError("useRenamePage", renameError);
      const message = toUserMessage(renameError);
      setError(message);
      useFeedbackStore.getState().pushFeedback("error", message);
      return undefined;
    } finally {
      inFlightRef.current = false;
      setIsRenaming(false);
    }
  }

  return { renamePage, isRenaming, error, clearError: () => setError(null) };
}
