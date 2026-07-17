import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";
import type { AsyncState } from "./asyncState";

export const RECENT_PAGES_SIDEBAR_LIMIT = 5;

/** Refetches on `recentVersion` (bumped by `usePage` after recording a visit), not `pagesVersion`. */
export function useRecentPages(limit: number = RECENT_PAGES_SIDEBAR_LIMIT): AsyncState<Page[]> {
  const repository = usePageRepository();
  const recentVersion = useDataVersionStore((s) => s.recentVersion);
  const [state, setState] = useState<AsyncState<Page[]>>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    repository
      .listRecentPages(limit)
      .then((pages) => {
        if (!cancelled) setState({ status: "success", data: pages });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useRecentPages", error);
        setState({ status: "error", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, limit, recentVersion]);

  return state;
}
