import { useEffect, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { LoadingState } from "../ui/LoadingState";
import { ErrorState } from "../ui/ErrorState";
import { useWhiteboardRepository } from "../../app/RepositoryContext";
import { logDevError, toUserMessage } from "../../lib/errorMessages";
import type { Whiteboard } from "../../domain/whiteboard";

type ListState =
  | { status: "loading" }
  | { status: "success"; data: Whiteboard[] }
  | { status: "error"; message: string };

/**
 * A small local picker for embedding an *existing* whiteboard into a page
 * — mirrors `PageLinkPickerDialog`'s shape. Lists only non-trashed
 * whiteboards (`listWhiteboards()` already excludes trashed and
 * templates — see `WhiteboardRepository`).
 */
export function WhiteboardPickerDialog({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (whiteboard: Whiteboard) => void;
}) {
  const whiteboardRepository = useWhiteboardRepository();
  const [listState, setListState] = useState<ListState>({ status: "loading" });
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setListState({ status: "loading" });
    whiteboardRepository
      .listWhiteboards()
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("WhiteboardPickerDialog.list", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [open, whiteboardRepository]);

  const boards =
    listState.status === "success"
      ? listState.data.filter((b) => b.title.toLowerCase().includes(query.trim().toLowerCase()))
      : [];

  return (
    <SidePanel
      open={open}
      titleId="whiteboard-picker-title"
      title="Embed a whiteboard"
      onClose={onClose}
    >
      <label className="sr-only" htmlFor="whiteboard-picker-search">
        Search whiteboards
      </label>
      <input
        id="whiteboard-picker-search"
        type="text"
        placeholder="Search whiteboards…"
        className="mb-3 w-full rounded border border-border bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-accent"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoFocus
      />
      {listState.status === "loading" && <LoadingState label="Loading whiteboards…" />}
      {listState.status === "error" && <ErrorState message={listState.message} />}
      {listState.status === "success" && boards.length === 0 && (
        <p className="px-1 py-2 text-sm text-muted-foreground">No matching whiteboards.</p>
      )}
      {listState.status === "success" && boards.length > 0 && (
        <ul aria-label="Whiteboards" className="flex flex-col gap-1">
          {boards.map((board) => (
            <li key={board.id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                onClick={() => onSelect(board)}
              >
                {board.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
