import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usePage } from "../hooks/usePage";
import { usePageTree } from "../hooks/usePageTree";
import { findNodeTitle, pageHasChildren } from "../lib/pageTreeUtils";
import { Skeleton } from "../components/ui/Skeleton";
import { Button } from "../components/ui/Button";
import { useCurrentPageContext } from "../app/CurrentPageContext";
import { EditablePageTitle } from "../components/pageHeader/EditablePageTitle";
import { PageHeaderActions } from "../components/pageHeader/PageHeaderActions";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * `/page/:pageId` — the route param is the single source of truth for the
 * selected page (not local component state), per docs/ARCHITECTURE.md.
 *
 * A trashed/not-found/invalid page renders the *same* "unavailable" state
 * regardless of how the route got there (direct navigation/reload, or the
 * page becoming trashed elsewhere while it was open) — see
 * docs/PHASE_1_PLAN.md "Post-trash navigation" for why a single code path
 * covers both cases instead of trying to auto-redirect only in one of them.
 */
export function PageView() {
  const { pageId } = useParams<{ pageId: string }>();
  const state = usePage(pageId);
  const treeState = usePageTree();
  const { setCurrentPageState } = useCurrentPageContext();
  const navigate = useNavigate();

  useEffect(() => {
    if (state.status === "loading") {
      setCurrentPageState({ status: "loading" });
    } else if (state.status === "success") {
      setCurrentPageState({ status: "ready", page: state.data });
    } else {
      setCurrentPageState({ status: "unavailable", reason: state.reason, message: state.message });
    }
    return () => setCurrentPageState({ status: "none" });
  }, [state, setCurrentPageState]);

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
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
        <div className="flex gap-2">
          {state.reason === "trashed" && (
            <Button size="sm" variant="secondary" onClick={() => navigate("/trash")}>
              Go to Trash
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => navigate("/")}>
            Go home
          </Button>
        </div>
      </div>
    );
  }

  const page = state.data;
  const parentName =
    page.parentId && treeState.status === "success"
      ? findNodeTitle(treeState.data, page.parentId) ?? "Root"
      : "Root";
  const hasChildren = treeState.status === "success" ? pageHasChildren(treeState.data, page.id) : false;

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <nav aria-label="Breadcrumb" className="mb-3 text-xs text-muted-foreground">
        {parentName} <span aria-hidden="true">/</span> {page.title.trim() || "Untitled"}
      </nav>

      <div className="mb-1 flex items-center justify-between gap-2">
        <EditablePageTitle page={page} />
        <PageHeaderActions page={page} hasChildren={hasChildren} />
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
