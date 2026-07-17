import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import { buildTrashTree, type TrashTreeNode } from "../lib/pageTreeUtils";
import type { AsyncState } from "./asyncState";

/** Loads trashed pages and groups them into root/descendant trees. Refetches on `trashVersion` (trash/restore). */
export function useTrashedPages(): AsyncState<TrashTreeNode[]> {
  const repository = usePageRepository();
  const trashVersion = useDataVersionStore((s) => s.trashVersion);
  const [state, setState] = useState<AsyncState<TrashTreeNode[]>>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    repository
      .listTrashedPages()
      .then((pages) => {
        if (!cancelled) setState({ status: "success", data: buildTrashTree(pages) });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useTrashedPages", error);
        setState({ status: "error", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, trashVersion]);

  return state;
}
