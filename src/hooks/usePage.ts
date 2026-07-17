import { useEffect, useRef, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { useDataVersionStore } from "../state/dataVersionStore";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import { isValidUuid } from "../lib/uuid";
import type { Page } from "../domain/page";

export type PageLoadState =
  | { status: "loading" }
  | { status: "success"; data: Page }
  | { status: "error"; reason: "invalid-id" | "not-found" | "trashed" | "error"; message: string };

/**
 * Loads a single page by route param and, on successful load of a
 * non-trashed page, records it as recently opened exactly once per
 * `pageId` (guarded by a ref, so it survives React StrictMode's
 * double-invoked effects in development without double side effects
 * beyond the repository's own idempotent upsert).
 *
 * Refetches when `pageId` changes OR when `currentPageVersion` bumps
 * (rename/trash/restore — see `src/state/dataVersionStore.ts`), so a
 * rename of the open page updates its own title and a trash/restore
 * affecting the open page is noticed even if triggered from elsewhere.
 *
 * Deliberately does NOT depend on `recentVersion`: recording a visit bumps
 * `recentVersion`, and if this effect depended on it, that would
 * immediately re-trigger the same fetch → record → bump cycle forever.
 * `currentPageVersion` is safe to depend on because nothing in this hook
 * bumps it (only rename/trash/restore mutation hooks do).
 */
export function usePage(pageId: string | undefined): PageLoadState {
  const repository = usePageRepository();
  const bumpRecentVersion = useDataVersionStore((s) => s.bumpRecentVersion);
  const currentPageVersion = useDataVersionStore((s) => s.currentPageVersion);
  const [state, setState] = useState<PageLoadState>({ status: "loading" });
  const recordedForPageIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pageId) return;

    if (!isValidUuid(pageId)) {
      setState({
        status: "error",
        reason: "invalid-id",
        message: "That page link isn't valid.",
      });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });

    repository
      .getPageById(pageId)
      .then(async (page) => {
        if (cancelled) return;

        if (page.isTrashed) {
          setState({
            status: "error",
            reason: "trashed",
            message: "This page is in Trash and isn't available right now.",
          });
          return;
        }

        setState({ status: "success", data: page });

        if (recordedForPageIdRef.current !== pageId) {
          recordedForPageIdRef.current = pageId;
          try {
            await repository.recordRecentPage(pageId);
            if (!cancelled) bumpRecentVersion();
          } catch (error) {
            // Non-fatal: failing to record "recently opened" shouldn't
            // block viewing the page itself.
            logDevError("usePage.recordRecentPage", error);
          }
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("usePage", error);
        const reason =
          error instanceof Error && error.name === "PageNotFoundError" ? "not-found" : "error";
        setState({ status: "error", reason, message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
    // Intentionally excludes recentVersion — see doc comment above.
  }, [repository, pageId, currentPageVersion]);

  return state;
}
