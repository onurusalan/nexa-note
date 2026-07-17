import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { PageTreeNode } from "../domain/page";
import type { AsyncState } from "./asyncState";

/**
 * Loads the full page tree and refetches whenever `pagesVersion` changes
 * (i.e. after a page is created — see docs/ARCHITECTURE.md "Data Refresh
 * Strategy"). Trashed pages are already excluded by
 * `PageRepository.getPageTree`.
 */
export function usePageTree(): AsyncState<PageTreeNode[]> {
  const repository = usePageRepository();
  const pagesVersion = useDataVersionStore((s) => s.pagesVersion);
  const [state, setState] = useState<AsyncState<PageTreeNode[]>>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    repository
      .getPageTree()
      .then((tree) => {
        if (!cancelled) setState({ status: "success", data: tree });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("usePageTree", error);
        setState({ status: "error", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, pagesVersion]);

  return state;
}
