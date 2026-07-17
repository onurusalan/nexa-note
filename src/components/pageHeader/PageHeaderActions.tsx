import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTrashPage } from "../../hooks/useTrashPage";
import { FavoriteToggle } from "./FavoriteToggle";
import { MoveToTrashDialog } from "./MoveToTrashDialog";
import { IconButton } from "../ui/IconButton";
import type { Page } from "../../domain/page";

export interface PageHeaderActionsProps {
  page: Page;
  hasChildren: boolean;
}

/**
 * The page-management control surface for a normal (non-trashed) page:
 * favorite/unfavorite and move-to-Trash. Rename lives in
 * `EditablePageTitle` right next to the title itself. Kept together here
 * (rather than also duplicating these controls per page-tree item) per
 * docs/PHASE_1_PLAN.md — Phase 1C keeps full page management primarily in
 * the selected-page header.
 */
export function PageHeaderActions({ page, hasChildren }: PageHeaderActionsProps) {
  const navigate = useNavigate();
  const { trashPage, isTrashing } = useTrashPage();
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function handleConfirmTrash() {
    const success = await trashPage(page.id);
    setConfirmOpen(false);
    if (success) navigate("/");
  }

  return (
    <div className="flex items-center gap-1">
      <FavoriteToggle pageId={page.id} />
      <IconButton label="Move to Trash" onClick={() => setConfirmOpen(true)}>
        <Trash2 aria-hidden="true" size={16} />
      </IconButton>
      <MoveToTrashDialog
        open={confirmOpen}
        pageTitle={page.title.trim() || "Untitled"}
        hasChildren={hasChildren}
        isTrashing={isTrashing}
        onConfirm={handleConfirmTrash}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
