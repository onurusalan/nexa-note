import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";
import type { AsyncState } from "./asyncState";

/** Read-only in Phase 1B: no favorite/unfavorite mutation is exposed yet. */
export function useFavorites(): AsyncState<Page[]> {
  const repository = usePageRepository();
  const pagesVersion = useDataVersionStore((s) => s.pagesVersion);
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
  }, [repository, pagesVersion]);

  return state;
}
