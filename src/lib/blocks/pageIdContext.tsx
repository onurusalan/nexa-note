import { createContext, useContext, type ReactNode } from "react";

/**
 * Makes the currently-open page's id available to custom block components
 * (currently just the image block, for attaching a newly-imported image to
 * the right page) without threading it through BlockNote's own
 * `{block, editor}` render props, which have no room for app-specific
 * context. Provided once by `BlockNoteEditor.tsx`, scoped to that one
 * editor instance (a new provider per page, matching the editor's own
 * per-page remount lifecycle — see docs/EDITOR_ARCHITECTURE.md "Editor
 * Lifecycle").
 */
const PageIdContext = createContext<string | null>(null);

export function PageIdProvider({ pageId, children }: { pageId: string; children: ReactNode }) {
  return <PageIdContext.Provider value={pageId}>{children}</PageIdContext.Provider>;
}

export function useCurrentPageId(): string {
  const pageId = useContext(PageIdContext);
  if (!pageId) {
    throw new Error("useCurrentPageId must be used within a PageIdProvider");
  }
  return pageId;
}
