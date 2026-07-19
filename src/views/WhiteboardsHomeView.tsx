import { useNavigate } from "react-router-dom";
import { LayoutGrid, Plus, Star, Trash2 } from "lucide-react";
import { useWhiteboards } from "../hooks/useWhiteboards";
import { Button } from "../components/ui/Button";
import { IconButton } from "../components/ui/IconButton";
import { LoadingState } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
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
        <div className="flex h-24 w-full items-center justify-center rounded-md bg-muted text-muted-foreground">
          <LayoutGrid aria-hidden="true" size={28} />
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

/**
 * `/whiteboards` — offline Miro-like whiteboard home: recent
 * whiteboards, favorites, create new. Templates/trash browsing are not
 * yet implemented — see docs/WHITEBOARD_ARCHITECTURE.md "Known Gaps".
 */
export function WhiteboardsHomeView() {
  const navigate = useNavigate();
  const {
    listState,
    favoritesState,
    isCreating,
    createError,
    createWhiteboard,
    busyWhiteboardId,
    actionError,
    toggleFavorite,
    moveToTrash,
  } = useWhiteboards();

  async function handleCreate() {
    const board = await createWhiteboard();
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  const whiteboards = listState.status === "success" ? listState.data : [];
  const favorites = favoritesState.status === "success" ? favoritesState.data : [];

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-foreground">Whiteboards</h1>
        <Button onClick={() => void handleCreate()} disabled={isCreating}>
          <Plus aria-hidden="true" size={16} className="mr-1.5" />
          {isCreating ? "Creating…" : "New whiteboard"}
        </Button>
      </div>
      <p className="mb-6 text-xs text-muted-foreground">
        Infinite offline canvases for diagrams, planning, and brainstorming — fully local, never
        synced.
      </p>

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

      {favorites.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Favorites
          </h2>
          <ul aria-label="Favorite whiteboards" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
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
  );
}
