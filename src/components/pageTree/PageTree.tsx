import { usePageTree } from "../../hooks/usePageTree";
import { PageTreeItem } from "./PageTreeItem";
import { LoadingState } from "../ui/LoadingState";
import { ErrorState } from "../ui/ErrorState";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/Button";
import { useCreatePage } from "../../hooks/useCreatePage";
import { useNavigate } from "react-router-dom";

export function PageTree({ activePageId }: { activePageId: string | undefined }) {
  const state = usePageTree();
  const { createRootPage, isCreating } = useCreatePage();
  const navigate = useNavigate();

  if (state.status === "loading") {
    return <LoadingState label="Loading pages…" />;
  }

  if (state.status === "error") {
    return <ErrorState message={state.message} />;
  }

  if (state.data.length === 0) {
    return (
      <EmptyState
        title="No pages yet"
        description="Create your first page to get started."
        action={
          <Button
            size="sm"
            disabled={isCreating}
            onClick={async () => {
              const page = await createRootPage();
              if (page) navigate(`/page/${page.id}`);
            }}
          >
            Create your first page
          </Button>
        }
      />
    );
  }

  return (
    <ul role="tree" aria-label="Pages">
      {state.data.map((node) => (
        <PageTreeItem key={node.id} node={node} depth={0} activePageId={activePageId} />
      ))}
    </ul>
  );
}
