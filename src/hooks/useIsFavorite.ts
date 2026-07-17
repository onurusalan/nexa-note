import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { AsyncState } from "./asyncState";

/**
 * A focused query for a single page's favorite status, rather than loading
 * the whole favorites list to derive one boolean. Shares `favoritesVersion`
 * with `useFavorites` (both are driven by the same `favorites` table), so
 * toggling a favorite refreshes both consistently without a dedicated
 * sixth counter.
 */
export function useIsFavorite(pageId: string | undefined): AsyncState<boolean> {
  const repository = usePageRepository();
  const favoritesVersion = useDataVersionStore((s) => s.favoritesVersion);
  const [state, setState] = useState<AsyncState<boolean>>({ status: "loading" });

  useEffect(() => {
    if (!pageId) {
      setState({ status: "success", data: false });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });

    repository
      .isFavorite(pageId)
      .then((result) => {
        if (!cancelled) setState({ status: "success", data: result });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useIsFavorite", error);
        setState({ status: "error", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, pageId, favoritesVersion]);

  return state;
}
