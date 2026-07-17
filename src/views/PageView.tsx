import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usePage } from "../hooks/usePage";
import { usePageTree } from "../hooks/usePageTree";
import { usePageContent } from "../hooks/usePageContent";
import { findNodeTitle, pageHasChildren } from "../lib/pageTreeUtils";
import { Skeleton } from "../components/ui/Skeleton";
import { Button } from "../components/ui/Button";
import { useCurrentPageContext } from "../app/CurrentPageContext";
import { EditablePageTitle } from "../components/pageHeader/EditablePageTitle";
import { PageHeaderActions } from "../components/pageHeader/PageHeaderActions";
import { BlockNoteEditor } from "../components/editor/BlockNoteEditor";
import type { Page } from "../domain/page";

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

      <PageBody key={page.id} page={page} />
    </div>
  );
}

/**
 * Loads and renders a page's body content. Split out from `PageView` so the
 * content hook (and, once content loads, the editor + its autosave
 * controller) only ever mounts for a page `usePage` has already confirmed
 * exists and isn't trashed — see docs/EDITOR_ARCHITECTURE.md "Content
 * Loading Flow" for why loading content and creating the editor must not
 * race a page-existence check.
 *
 * Keyed by `page.id` at the call site (see `PageView` below) so navigating
 * to a different page always remounts this component — a fresh
 * `usePageContent` fetch, and once it resolves, a fresh `BlockNoteEditor`
 * instance — rather than trying to swap content into a live editor.
 */
function PageBody({ page }: { page: Page }) {
  const state = usePageContent(page.id);

  if (state.status === "loading") {
    return (
      <div className="flex flex-1 flex-col gap-3 pt-4" aria-label="Page content loading">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <p role="alert" className="max-w-sm text-sm text-destructive">
          {state.message}
        </p>
      </div>
    );
  }

  return <BlockNoteEditor pageId={page.id} initialBlocks={state.data.blocks} />;
}
