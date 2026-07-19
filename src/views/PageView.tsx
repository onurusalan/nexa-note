import { useCallback, useEffect, useState } from "react";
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
import { useDataVersionStore } from "../state/dataVersionStore";
import { useRecoveryDetection } from "../hooks/useRecoveryDetection";
import { RecoveryBanner } from "../components/recovery/RecoveryBanner";
import { PageContentColumn } from "../components/layout/PageContentColumn";
import { serializeBlocks } from "../lib/pageContentCodec";
import { useWorkspacePreferencesStore } from "../settings/workspacePreferencesStore";
import type { Page } from "../domain/page";
import type { EditorBlock } from "../domain/pageContent";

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
  const bumpCurrentPageVersion = useDataVersionStore((s) => s.bumpCurrentPageVersion);
  const bumpTreeVersion = useDataVersionStore((s) => s.bumpTreeVersion);
  const showBreadcrumbs = useWorkspacePreferencesStore((s) => s.showBreadcrumbs);
  const [contentRefreshToken, setContentRefreshToken] = useState(0);
  const [loadedBlocks, setLoadedBlocks] = useState<EditorBlock[] | null>(null);

  const handleContentRestored = useCallback(() => {
    // Phase C: a version/recovery restore changed canonical title/content
    // underneath the currently-open page. Bumping these forces `usePage`
    // to re-fetch the (possibly changed) title and the sidebar tree to
    // reflect it; `contentRefreshToken` forces `PageBody` to remount with
    // a fresh `usePageContent` fetch and a brand-new `BlockNoteEditor` +
    // autosave controller — never a live update of the mounted editor —
    // so there is no window where a stale in-flight autosave could
    // overwrite the just-restored content. See
    // docs/VERSION_HISTORY_ARCHITECTURE.md "Restore Flow".
    setLoadedBlocks(null);
    setContentRefreshToken((t) => t + 1);
    bumpCurrentPageVersion();
    bumpTreeVersion();
  }, [bumpCurrentPageVersion, bumpTreeVersion]);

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
      <div className="flex flex-col px-8 py-6">
        <PageContentColumn className="flex flex-col gap-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-32" />
        </PageContentColumn>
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
      <PageContentColumn>
        <nav
          aria-label="Breadcrumb"
          className={showBreadcrumbs ? "mb-3 text-xs text-muted-foreground" : "sr-only"}
        >
          {parentName} <span aria-hidden="true">/</span> {page.title.trim() || "Untitled"}
        </nav>

        <div className="mb-1 flex items-center justify-between gap-2">
          <EditablePageTitle page={page} />
          <PageHeaderActions
            page={page}
            hasChildren={hasChildren}
            currentBlocks={loadedBlocks}
            onContentRestored={handleContentRestored}
          />
        </div>

        <p className="mb-6 text-xs text-muted-foreground">
          Created {formatDate(page.createdAt)} · Updated {formatDate(page.updatedAt)}
        </p>
      </PageContentColumn>

      <PageBody
        key={`${page.id}:${contentRefreshToken}`}
        page={page}
        contentRefreshToken={contentRefreshToken}
        onContentLoaded={setLoadedBlocks}
        onContentRestored={handleContentRestored}
      />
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
function PageBody({
  page,
  contentRefreshToken,
  onContentLoaded,
  onContentRestored,
}: {
  page: Page;
  contentRefreshToken: number;
  onContentLoaded: (blocks: EditorBlock[]) => void;
  onContentRestored: () => void;
}) {
  const state = usePageContent(page.id, contentRefreshToken);
  const [recoveryResolved, setRecoveryResolved] = useState(false);

  useEffect(() => {
    if (state.status === "success") onContentLoaded(state.data.blocks);
    // onContentLoaded is a stable setState reference from the parent —
    // intentionally excluded so this only re-fires when `state` itself
    // changes (a real fetch/refetch), not on every parent render.
  }, [state]);

  const contentJson = state.status === "success" ? serializeBlocks(state.data.blocks) : "";
  const schemaVersion = state.status === "success" ? state.data.schemaVersion : 1;
  const recovery = useRecoveryDetection(page.id, page.title, contentJson, schemaVersion);

  if (state.status === "loading") {
    return (
      <PageContentColumn className="flex flex-1 flex-col gap-3 pt-4">
        <div aria-label="Page content loading" className="flex flex-col gap-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      </PageContentColumn>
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

  return (
    <>
      {recovery.status === "found" && !recoveryResolved && (
        <RecoveryBanner
          draft={recovery.draft}
          onResolved={(restored) => {
            setRecoveryResolved(true);
            if (restored) onContentRestored();
          }}
        />
      )}
      <BlockNoteEditor pageId={page.id} title={page.title} initialBlocks={state.data.blocks} />
    </>
  );
}
