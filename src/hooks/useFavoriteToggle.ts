import { useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { useFeedbackStore } from "../state/feedbackStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";

export interface UseFavoriteToggleResult {
  addFavorite: (pageId: string) => Promise<boolean>;
  removeFavorite: (pageId: string) => Promise<boolean>;
  isMutating: boolean;
  error: string | null;
}

/** Wraps `PageRepository.addFavorite`/`removeFavorite`, bumping `favoritesVersion` on success. Guards duplicate submissions with a ref. */
export function useFavoriteToggle(): UseFavoriteToggleResult {
  const repository = usePageRepository();
  const bumpFavoritesVersion = useDataVersionStore((s) => s.bumpFavoritesVersion);
  const [isMutating, setIsMutating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function run(fn: () => Promise<unknown>, successMessage: string): Promise<boolean> {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setIsMutating(true);
    setError(null);

    try {
      await fn();
      bumpFavoritesVersion();
      useFeedbackStore.getState().pushFeedback("success", successMessage);
      return true;
    } catch (favoriteError) {
      logDevError("useFavoriteToggle", favoriteError);
      const message = toUserMessage(favoriteError);
      setError(message);
      useFeedbackStore.getState().pushFeedback("error", message);
      return false;
    } finally {
      inFlightRef.current = false;
      setIsMutating(false);
    }
  }

  return {
    addFavorite: (pageId) => run(() => repository.addFavorite(pageId), "Added to favorites."),
    removeFavorite: (pageId) =>
      run(() => repository.removeFavorite(pageId), "Removed from favorites."),
    isMutating,
    error,
  };
}
