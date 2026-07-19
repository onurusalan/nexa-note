import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { LayoutGrid, Plus, RotateCcw, Sparkles, Star, Trash2 } from "lucide-react";
import { useWhiteboards } from "../hooks/useWhiteboards";
import { Button } from "../components/ui/Button";
import { IconButton } from "../components/ui/IconButton";
import { LoadingState } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { TemplatePickerDialog } from "../components/whiteboard/TemplatePickerDialog";
import type { WhiteboardTemplate } from "../lib/whiteboard/templates";
import type { Whiteboard } from "../domain/whiteboard";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function WhiteboardCard({
  whiteboard,
  busy,
  onOpen,
  onToggleFavorite,
  onTrash,
}: {
  whiteboard: Whiteboard;
  busy: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onTrash: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <button type="button" className="flex flex-col items-start gap-1 text-left" onClick={onOpen}>
        <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
          {whiteboard.thumbnailDataUrl ? (
            <img
              src={whiteboard.thumbnailDataUrl}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          ) : (
            <LayoutGrid aria-hidden="true" size={28} />
          )}
        </div>
        <span className="mt-1 font-medium text-foreground">{whiteboard.title}</span>
        <span className="text-xs text-muted-foreground">Updated {formatDate(whiteboard.updatedAt)}</span>
      </button>
      <div className="flex items-center justify-between">
        <IconButton
          label={whiteboard.isFavorite ? "Remove from favorites" : "Add to favorites"}
          onClick={onToggleFavorite}
          disabled={busy}
        >
          <Star
            aria-hidden="true"
            size={16}
            className={whiteboard.isFavorite ? "fill-current text-amber-500" : ""}
          />
        </IconButton>
        <IconButton label="Move to Trash" onClick={onTrash} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

function TrashedWhiteboardCard({
  whiteboard,
  busy,
  onRestore,
  onRequestDelete,
}: {
  whiteboard: Whiteboard;
  busy: boolean;
  onRestore: () => void;
  onRequestDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
        {whiteboard.thumbnailDataUrl ? (
          <img
            src={whiteboard.thumbnailDataUrl}
            alt=""
            className="h-full w-full object-contain"
            draggable={false}
          />
        ) : (
          <LayoutGrid aria-hidden="true" size={28} />
        )}
      </div>
      <span className="mt-1 font-medium text-foreground">{whiteboard.title}</span>
      <span className="text-xs text-muted-foreground">
        Trashed {whiteboard.trashedAt ? formatDate(whiteboard.trashedAt) : ""}
      </span>
      <div className="flex items-center justify-between">
        <Button size="sm" variant="secondary" onClick={onRestore} disabled={busy}>
          <RotateCcw aria-hidden="true" size={14} className="mr-1" />
          Restore
        </Button>
        <IconButton label="Delete permanently" onClick={onRequestDelete} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

type Tab = "boards" | "trash";

/**
 * `/whiteboards` — offline Miro-like whiteboard home: recent
 * whiteboards, favorites, create new, and a Trash tab (restore /
 * permanent delete). Templates/embedded blocks are not yet implemented
 * — see docs/WHITEBOARD_ARCHITECTURE.md "Known Gaps".
 */
export function WhiteboardsHomeView() {
  const navigate = useNavigate();
  const {
    listState,
    favoritesState,
    trashState,
    isCreating,
    createError,
    createWhiteboard,
    busyWhiteboardId,
    actionError,
    toggleFavorite,
    moveToTrash,
    restoreFromTrash,
    deletePermanently,
  } = useWhiteboards();
  const [tab, setTab] = useState<Tab>("boards");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);

  async function handleCreate() {
    const board = await createWhiteboard();
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  async function handleUseTemplate(template: WhiteboardTemplate) {
    setTemplatePickerOpen(false);
    const board = await createWhiteboard(template.title, template.sceneJson);
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteId) return;
    await deletePermanently(pendingDeleteId);
    setPendingDeleteId(null);
  }

  const whiteboards = listState.status === "success" ? listState.data : [];
  const favorites = favoritesState.status === "success" ? favoritesState.data : [];
  const trashed = trashState.status === "success" ? trashState.data : [];

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-foreground">Whiteboards</h1>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setTemplatePickerOpen(true)} disabled={isCreating}>
            <Sparkles aria-hidden="true" size={16} className="mr-1.5" />
            New from template
          </Button>
          <Button onClick={() => void handleCreate()} disabled={isCreating}>
            <Plus aria-hidden="true" size={16} className="mr-1.5" />
            {isCreating ? "Creating…" : "New whiteboard"}
          </Button>
        </div>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Infinite offline canvases for diagrams, planning, and brainstorming — fully local, never
        synced.
      </p>

      <div role="tablist" aria-label="Whiteboards sections" className="mb-6 flex gap-1 border-b border-border">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "boards"}
          className={`px-3 py-2 text-sm ${
            tab === "boards"
              ? "border-b-2 border-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setTab("boards")}
        >
          Boards
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "trash"}
          className={`px-3 py-2 text-sm ${
            tab === "trash"
              ? "border-b-2 border-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setTab("trash")}
        >
          Trash
        </button>
      </div>

      {createError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {createError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {actionError}
        </p>
      )}

      {tab === "boards" && (
        <div role="tabpanel" aria-label="Boards">
          {favorites.length > 0 && (
            <div className="mb-6">
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Favorites
              </h2>
              <ul
                aria-label="Favorite whiteboards"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              >
                {favorites.map((board) => (
                  <WhiteboardCard
                    key={board.id}
                    whiteboard={board}
                    busy={busyWhiteboardId === board.id}
                    onOpen={() => navigate(`/whiteboards/${board.id}`)}
                    onToggleFavorite={() => void toggleFavorite(board.id, !board.isFavorite)}
                    onTrash={() => void moveToTrash(board.id)}
                  />
                ))}
              </ul>
            </div>
          )}

          <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            All whiteboards
          </h2>
          {listState.status === "loading" && <LoadingState label="Loading whiteboards…" />}
          {listState.status === "error" && <ErrorState message={listState.message} />}
          {listState.status === "success" && whiteboards.length === 0 && (
            <EmptyState
              title="No whiteboards yet"
              description="Create your first whiteboard to start diagramming, planning, or brainstorming."
            />
          )}
          {listState.status === "success" && whiteboards.length > 0 && (
            <ul aria-label="Whiteboards" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {whiteboards.map((board) => (
                <WhiteboardCard
                  key={board.id}
                  whiteboard={board}
                  busy={busyWhiteboardId === board.id}
                  onOpen={() => navigate(`/whiteboards/${board.id}`)}
                  onToggleFavorite={() => void toggleFavorite(board.id, !board.isFavorite)}
                  onTrash={() => void moveToTrash(board.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "trash" && (
        <div role="tabpanel" aria-label="Trash">
          {trashState.status === "loading" && <LoadingState label="Loading Trash…" />}
          {trashState.status === "error" && <ErrorState message={trashState.message} />}
          {trashState.status === "success" && trashed.length === 0 && (
            <EmptyState
              title="Whiteboard Trash is empty"
              description="Whiteboards you move to Trash will appear here until restored or permanently deleted."
            />
          )}
          {trashState.status === "success" && trashed.length > 0 && (
            <ul aria-label="Trashed whiteboards" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {trashed.map((board) => (
                <TrashedWhiteboardCard
                  key={board.id}
                  whiteboard={board}
                  busy={busyWhiteboardId === board.id}
                  onRestore={() => void restoreFromTrash(board.id)}
                  onRequestDelete={() => setPendingDeleteId(board.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={pendingDeleteId !== null}
        title="Permanently delete this whiteboard?"
        description="This deletes the whiteboard and all of its revisions. This cannot be undone."
        confirmLabel="Delete permanently"
        destructive
        isConfirming={busyWhiteboardId === pendingDeleteId}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />

      <TemplatePickerDialog
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
        onSelect={(template) => void handleUseTemplate(template)}
      />
    </div>
  );
}
