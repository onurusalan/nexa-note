import { useState } from "react";
import { BookOpen, Focus, History, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTrashPage } from "../../hooks/useTrashPage";
import { FavoriteToggle } from "./FavoriteToggle";
import { MoveToTrashDialog } from "./MoveToTrashDialog";
import { PageExportMenu } from "./PageExportMenu";
import { IconButton } from "../ui/IconButton";
import { VersionHistoryPanel } from "../versionHistory/VersionHistoryPanel";
import { useUiStore } from "../../state/uiStore";
import type { Page } from "../../domain/page";
import type { EditorBlock } from "../../domain/pageContent";

export interface PageHeaderActionsProps {
  page: Page;
  hasChildren: boolean;
  /** Current editor content, for the version-history diff summary — `null` while content is still loading. */
  currentBlocks: EditorBlock[] | null;
  /** Called after a version restore succeeds, so the caller can refresh the editor/page state. */
  onContentRestored: () => void;
}

/**
 * The page-management control surface for a normal (non-trashed) page:
 * favorite/unfavorite and move-to-Trash. Rename lives in
 * `EditablePageTitle` right next to the title itself. Kept together here
 * (rather than also duplicating these controls per page-tree item) per
 * docs/PHASE_1_PLAN.md — Phase 1C keeps full page management primarily in
 * the selected-page header.
 */
export function PageHeaderActions({
  page,
  hasChildren,
  currentBlocks,
  onContentRestored,
}: PageHeaderActionsProps) {
  const navigate = useNavigate();
  const { trashPage, isTrashing } = useTrashPage();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const enterFocusMode = useUiStore((s) => s.enterFocusMode);
  const readingMode = useUiStore((s) => s.readingMode);
  const toggleReadingMode = useUiStore((s) => s.toggleReadingMode);

  async function handleConfirmTrash() {
    const success = await trashPage(page.id);
    setConfirmOpen(false);
    if (success) navigate("/");
  }

  return (
    <div className="flex items-center gap-1">
      <FavoriteToggle pageId={page.id} />
      <IconButton
        label="Version history"
        onClick={() => setHistoryOpen(true)}
        disabled={currentBlocks === null}
      >
        <History aria-hidden="true" size={16} />
      </IconButton>
      {currentBlocks !== null && <PageExportMenu title={page.title} icon={page.icon} blocks={currentBlocks} />}
      <IconButton label="Enter Focus Mode" onClick={enterFocusMode}>
        <Focus aria-hidden="true" size={16} />
      </IconButton>
      <IconButton
        label={readingMode ? "Exit Reading Mode" : "Enter Reading Mode"}
        active={readingMode}
        onClick={toggleReadingMode}
      >
        <BookOpen aria-hidden="true" size={16} />
      </IconButton>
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
      {currentBlocks !== null && (
        <VersionHistoryPanel
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          pageId={page.id}
          currentTitle={page.title}
          currentBlocks={currentBlocks}
          onRestored={onContentRestored}
        />
      )}
    </div>
  );
}
