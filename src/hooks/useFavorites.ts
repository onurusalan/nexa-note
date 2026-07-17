import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";
import type { AsyncState } from "./asyncState";

/** Refetches whenever `favoritesVersion` changes (favorite/unfavorite/rename/trash/restore). */
export function useFavorites(): AsyncState<Page[]> {
  const repository = usePageRepository();
  const favoritesVersion = useDataVersionStore((s) => s.favoritesVersion);
  const [state, setState] = useState<AsyncState<Page[]>>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    repository
      .listFavorites()
      .then((favorites) => {
        if (!cancelled) setState({ status: "success", data: favorites });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useFavorites", error);
        setState({ status: "error", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, favoritesVersion]);

  return state;
}
