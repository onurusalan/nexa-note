import { useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { useUiStore } from "../state/uiStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Page } from "../domain/page";

export const DEFAULT_NEW_PAGE_TITLE = "Untitled";

export interface UseCreatePageResult {
  createRootPage: () => Promise<Page | undefined>;
  createChildPage: (parentId: string) => Promise<Page | undefined>;
  isCreating: boolean;
  error: string | null;
}

/**
 * Wraps `PageRepository.createPage` with a duplicate-submission guard (a
 * ref, not just `isCreating` state, so a second click landing before React
 * re-renders is still blocked) and bumps `pagesVersion` on success so the
 * tree/favorites refetch. On success under a parent, also expands that
 * parent in the (ephemeral) UI tree-expansion state.
 */
export function useCreatePage(): UseCreatePageResult {
  const repository = usePageRepository();
  const bumpPagesVersion = useDataVersionStore((s) => s.bumpPagesVersion);
  const setPageExpanded = useUiStore((s) => s.setPageExpanded);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  async function create(parentId: string | null): Promise<Page | undefined> {
    if (inFlightRef.current) return undefined;
    inFlightRef.current = true;
    setIsCreating(true);
    setError(null);

    try {
      const page = await repository.createPage({
        title: DEFAULT_NEW_PAGE_TITLE,
        parentId,
      });
      bumpPagesVersion();
      if (parentId) setPageExpanded(parentId, true);
      return page;
    } catch (creationError) {
      logDevError("useCreatePage", creationError);
      setError(toUserMessage(creationError));
      return undefined;
    } finally {
      inFlightRef.current = false;
      setIsCreating(false);
    }
  }

  return {
    createRootPage: () => create(null),
    createChildPage: (parentId: string) => create(parentId),
    isCreating,
    error,
  };
}
