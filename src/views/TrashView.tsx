import { useTrashedPages } from "../hooks/useTrashedPages";
import { usePageTree } from "../hooks/usePageTree";
import { useDataVersionStore } from "../state/dataVersionStore";
import { TrashTree } from "../components/trash/TrashTree";
import { LoadingState } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import { findNodeTitle } from "../lib/pageTreeUtils";

/** `/trash` — soft-deleted pages, grouped into root/descendant trees (see docs/DATABASE_SCHEMA.md "Trash display strategy"). No permanent-delete action exists here by design. */
export function TrashView() {
  const state = useTrashedPages();
  const treeState = usePageTree();
  const bumpTrashVersion = useDataVersionStore((s) => s.bumpTrashVersion);

  function findActivePageTitle(id: string): string | undefined {
    return treeState.status === "success" ? findNodeTitle(treeState.data, id) : undefined;
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <h1 className="mb-1 text-2xl font-semibold text-foreground">Trash</h1>
      <p className="mb-6 text-xs text-muted-foreground">
        Pages here have been moved to Trash and aren't in your workspace. Restore a page to bring
        it back.
      </p>

      {state.status === "loading" && <LoadingState label="Loading Trash…" />}

      {state.status === "error" && (
        <ErrorState message={state.message} onRetry={bumpTrashVersion} />
      )}

      {state.status === "success" && state.data.length === 0 && (
        <EmptyState
          title="Trash is empty"
          description="Pages you move to Trash will appear here."
        />
      )}

      {state.status === "success" && state.data.length > 0 && (
        <TrashTree nodes={state.data} findActivePageTitle={findActivePageTitle} />
      )}
    </div>
  );
}
