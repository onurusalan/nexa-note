import { useEffect, useState } from "react";
import { usePageRepository } from "../app/RepositoryContext";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { PageContent } from "../domain/pageContent";

export type PageContentLoadState =
  | { status: "loading" }
  | { status: "success"; data: PageContent }
  | {
      status: "error";
      reason: "not-found" | "invalid-content" | "unsupported-schema" | "error";
      message: string;
    };

/**
 * Loads a page's body content, separately from `usePage` (which loads
 * title/metadata). Callers must only invoke this once the containing page
 * itself is known to be loaded and not trashed — see `PageView`, which
 * only renders the editor (and therefore only mounts this hook) once
 * `usePage` reaches its `success` state, per docs/EDITOR_ARCHITECTURE.md
 * "Content Loading Flow": creating an editor, or fetching content, before
 * the page itself is confirmed to exist/not-be-trashed risks racing an
 * empty/default document into existence before real content has loaded.
 *
 * Refetches only when `pageId` changes — a content save does not bump any
 * shared invalidation counter (see docs/EDITOR_ARCHITECTURE.md "Refresh and
 * Metadata Behavior"), so this hook does not re-fetch after its own saves.
 *
 * `reloadToken` (Phase C): an opaque caller-controlled value — bumping it
 * forces a refetch without changing `pageId`. Used after a version-history
 * or recovery restore, where canonical content changed underneath the
 * currently-open page and the editor must be refreshed with the new
 * content rather than continuing to autosave over it. Defaults to `0` so
 * every existing caller that never passes it keeps refetching only on
 * `pageId` change, unchanged.
 */
export function usePageContent(pageId: string, reloadToken: number = 0): PageContentLoadState {
  const repository = usePageRepository();
  const [state, setState] = useState<PageContentLoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    repository
      .getPageContent(pageId)
      .then((content) => {
        if (cancelled) return;
        setState({ status: "success", data: content });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("usePageContent", error);
        const name = error instanceof Error ? error.name : undefined;
        const reason =
          name === "ContentNotFoundError" || name === "PageNotFoundError"
            ? "not-found"
            : name === "InvalidContentError"
              ? "invalid-content"
              : name === "UnsupportedSchemaVersionError"
                ? "unsupported-schema"
                : "error";
        setState({ status: "error", reason, message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, pageId, reloadToken]);

  return state;
}
