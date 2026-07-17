import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { usePage } from "../hooks/usePage";
import { usePageTree } from "../hooks/usePageTree";
import { findNodeTitle } from "../lib/pageTreeUtils";
import { Skeleton } from "../components/ui/Skeleton";
import { ErrorState } from "../components/ui/ErrorState";
import { useCurrentPageContext } from "../app/CurrentPageContext";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * `/page/:pageId` — the route param is the single source of truth for the
 * selected page (not local component state), per docs/ARCHITECTURE.md.
 */
export function PageView() {
  const { pageId } = useParams<{ pageId: string }>();
  const state = usePage(pageId);
  const treeState = usePageTree();
  const { setCurrentPage } = useCurrentPageContext();

  useEffect(() => {
    setCurrentPage(state.status === "success" ? state.data : null);
    return () => setCurrentPage(null);
  }, [state, setCurrentPage]);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-3 px-8 py-6">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-32" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex h-full items-center justify-center">
        <ErrorState message={state.message} />
      </div>
    );
  }

  const page = state.data;
  const title = page.title.trim() || "Untitled";
  const parentName =
    page.parentId && treeState.status === "success"
      ? findNodeTitle(treeState.data, page.parentId) ?? "Root"
      : "Root";

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-muted-foreground">
        {parentName} <span aria-hidden="true">/</span> {title}
      </nav>

      <div className="mb-1 flex items-center gap-2">
        <FileText aria-hidden="true" size={22} className="shrink-0 text-muted-foreground" />
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
      </div>

      <p className="mb-6 text-xs text-muted-foreground">
        Created {formatDate(page.createdAt)} · Updated {formatDate(page.updatedAt)}
      </p>

      <div
        aria-label="Page content placeholder"
        className="flex flex-1 items-start justify-center rounded-md border border-dashed border-border px-6 py-12"
      >
        <p className="max-w-sm text-center text-sm text-muted-foreground">
          The block editor will be added in Phase 2. This page's content isn't editable yet.
        </p>
      </div>
    </div>
  );
}
