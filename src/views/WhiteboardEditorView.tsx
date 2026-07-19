import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Star } from "lucide-react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { useWhiteboardAutosave } from "../hooks/useWhiteboardAutosave";
import { useThemeStore } from "../state/themeStore";
import { IconButton } from "../components/ui/IconButton";
import { ErrorState } from "../components/ui/ErrorState";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Whiteboard } from "../domain/whiteboard";
import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";

// Lazy-loaded: Excalidraw's bundle should never be parsed on every
// NexaNote startup, only when a whiteboard is actually opened — see
// docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading".
const WhiteboardCanvas = lazy(() =>
  import("../components/whiteboard/WhiteboardCanvas").then((m) => ({ default: m.WhiteboardCanvas })),
);

function parseInitialData(sceneJson: string): ExcalidrawInitialDataState | null {
  try {
    const parsed = JSON.parse(sceneJson) as {
      elements?: unknown;
      appState?: Record<string, unknown>;
      files?: unknown;
    };
    return {
      elements: (parsed.elements as ExcalidrawInitialDataState["elements"]) ?? [],
      appState: (parsed.appState as ExcalidrawInitialDataState["appState"]) ?? {},
      files: (parsed.files as ExcalidrawInitialDataState["files"]) ?? {},
    };
  } catch {
    return null;
  }
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

/**
 * `/whiteboards/:whiteboardId` — the full-page canvas-focused
 * whiteboard editor. Loads the whiteboard's current scene once on
 * mount (Excalidraw owns all further in-canvas state itself), wires
 * `onChange` to the debounced autosave hook, and flushes any pending
 * save when navigating away.
 */
export function WhiteboardEditorView() {
  const { whiteboardId } = useParams<{ whiteboardId: string }>();
  const navigate = useNavigate();
  const whiteboardRepository = useWhiteboardRepository();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [whiteboard, setWhiteboard] = useState<Whiteboard | null>(null);
  const initialDataRef = useRef<ExcalidrawInitialDataState | null>(null);
  const { saveStatus, notifyChange, flush } = useWhiteboardAutosave(whiteboardId ?? null);
  // NexaNote's own theme store is the single source of truth — `resolved`
  // ("light" | "dark") already accounts for the user's "system" preference
  // and OS-level changes (see src/state/themeStore.ts); Excalidraw's own
  // `theme` prop just mirrors it, never a second independent setting.
  const resolvedTheme = useThemeStore((s) => s.resolved);

  useEffect(() => {
    if (!whiteboardId) return;
    let cancelled = false;
    setState({ status: "loading" });
    whiteboardRepository
      .getWhiteboardById(whiteboardId)
      .then((board) => {
        if (cancelled) return;
        setWhiteboard(board);
        initialDataRef.current = parseInitialData(board.sceneJson);
        setState({ status: "ready" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("WhiteboardEditorView.load", error);
        setState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [whiteboardId, whiteboardRepository]);

  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );

  async function handleToggleFavorite() {
    if (!whiteboard) return;
    const updated = await whiteboardRepository.setFavorite(whiteboard.id, !whiteboard.isFavorite);
    setWhiteboard(updated);
  }

  const saveStatusLabel = useMemo(() => {
    switch (saveStatus) {
      case "saving":
        return "Saving…";
      case "saved":
        return "Saved";
      case "error":
        return "Couldn't save";
      default:
        return "";
    }
  }, [saveStatus]);

  if (state.status === "error") {
    return (
      <div className="flex h-full flex-col p-8">
        <ErrorState message={state.message} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton label="Back to Whiteboards" onClick={() => navigate("/whiteboards")}>
            <ArrowLeft aria-hidden="true" size={16} />
          </IconButton>
          <span className="truncate text-sm font-medium text-foreground">
            {whiteboard?.title ?? "Loading…"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {saveStatusLabel}
          </span>
          {whiteboard && (
            <IconButton
              label={whiteboard.isFavorite ? "Remove from favorites" : "Add to favorites"}
              onClick={() => void handleToggleFavorite()}
            >
              <Star
                aria-hidden="true"
                size={16}
                className={whiteboard.isFavorite ? "fill-current text-amber-500" : ""}
              />
            </IconButton>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {state.status === "ready" && (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2 className="nn-spin" size={20} aria-hidden="true" />
              </div>
            }
          >
            <WhiteboardCanvas
              initialData={initialDataRef.current}
              onSceneChange={notifyChange}
              theme={resolvedTheme}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
