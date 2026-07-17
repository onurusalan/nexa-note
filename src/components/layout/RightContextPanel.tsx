import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { usePageTree } from "../../hooks/usePageTree";
import { IconButton } from "../ui/IconButton";
import { Skeleton } from "../ui/Skeleton";
import { useUiStore } from "../../state/uiStore";
import { findNodeTitle } from "../../lib/pageTreeUtils";
import { useCurrentPageContext } from "../../app/CurrentPageContext";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function RightContextPanel() {
  const collapsed = useUiStore((s) => s.rightPanelCollapsed);
  const toggleRightPanel = useUiStore((s) => s.toggleRightPanel);

  if (collapsed) {
    return (
      <div className="flex h-full w-10 shrink-0 flex-col items-center border-l border-border pt-2">
        <IconButton label="Expand details panel" onClick={toggleRightPanel}>
          <PanelRightOpen aria-hidden="true" size={16} />
        </IconButton>
      </div>
    );
  }

  return (
    <aside
      aria-label="Page details"
      className="flex h-full w-64 shrink-0 flex-col border-l border-border"
    >
      <div className="flex h-12 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Details
        </span>
        <IconButton label="Collapse details panel" onClick={toggleRightPanel}>
          <PanelRightClose aria-hidden="true" size={16} />
        </IconButton>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <PageDetails />
      </div>
    </aside>
  );
}

/**
 * Reads the page loaded by `PageView` (via `CurrentPageContext`) rather
 * than fetching it again itself — a single `/page/:id` view has exactly
 * one `usePage` call (in `PageView`), so a page is only ever recorded as
 * "recently opened" once per visit. See docs/ARCHITECTURE.md "Data Refresh
 * Strategy".
 *
 * Explicitly handles every `CurrentPageState` branch (none/loading/ready/
 * unavailable) so a failed page load no longer leaves this panel stuck on
 * an indefinite skeleton — the Phase 1B limitation fixed in Phase 1C.
 */
function PageDetails() {
  const { currentPageState } = useCurrentPageContext();
  const treeState = usePageTree();

  if (currentPageState.status === "none") {
    return <p className="text-sm text-muted-foreground">Select a page to see its details.</p>;
  }

  if (currentPageState.status === "loading") {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }

  if (currentPageState.status === "unavailable") {
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        {currentPageState.message}
      </p>
    );
  }

  const page = currentPageState.page;
  const parentName =
    page.parentId && treeState.status === "success"
      ? findNodeTitle(treeState.data, page.parentId) ?? "Root page"
      : "Root page";

  return (
    <dl className="flex flex-col gap-3 text-sm">
      <div>
        <dt className="text-xs font-medium text-muted-foreground">Page ID</dt>
        <dd className="mt-0.5 break-all font-mono text-xs text-foreground/80">{page.id}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted-foreground">Parent</dt>
        <dd className="mt-0.5 text-foreground">{parentName}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted-foreground">Created</dt>
        <dd className="mt-0.5 text-foreground">{formatDate(page.createdAt)}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium text-muted-foreground">Last updated</dt>
        <dd className="mt-0.5 text-foreground">{formatDate(page.updatedAt)}</dd>
      </div>
      <p className="mt-1 border-t border-border pt-3 text-xs text-muted-foreground">
        Properties and page details will be expanded in a later phase.
      </p>
    </dl>
  );
}
