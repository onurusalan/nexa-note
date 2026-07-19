import { useEffect, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { LoadingState } from "../ui/LoadingState";
import { ErrorState } from "../ui/ErrorState";
import { usePageRepository } from "../../app/RepositoryContext";
import { logDevError, toUserMessage } from "../../lib/errorMessages";
import type { Page } from "../../domain/page";

type ListState = { status: "loading" } | { status: "success"; data: Page[] } | { status: "error"; message: string };

/**
 * A small local page picker for linking a whiteboard element to a
 * NexaNote page — never shows a raw UUID to the user, only titles;
 * the caller receives the stable page id to store on the element's
 * `link` (`nexanote://page/<uuid>`), never the title itself (titles
 * can change; the id is what stays stable — see
 * docs/WHITEBOARD_ARCHITECTURE.md "Page Links").
 */
export function PageLinkPickerDialog({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (page: Page) => void;
}) {
  const pageRepository = usePageRepository();
  const [listState, setListState] = useState<ListState>({ status: "loading" });
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setListState({ status: "loading" });
    pageRepository
      .listPages()
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("PageLinkPickerDialog.list", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [open, pageRepository]);

  const pages =
    listState.status === "success"
      ? listState.data.filter(
          (p) => !p.isTrashed && p.title.toLowerCase().includes(query.trim().toLowerCase()),
        )
      : [];

  return (
    <SidePanel open={open} titleId="page-link-picker-title" title="Link to a page" onClose={onClose}>
      <label className="sr-only" htmlFor="page-link-picker-search">
        Search pages
      </label>
      <input
        id="page-link-picker-search"
        type="text"
        placeholder="Search pages…"
        className="mb-3 w-full rounded border border-border bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-accent"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoFocus
      />
      {listState.status === "loading" && <LoadingState label="Loading pages…" />}
      {listState.status === "error" && <ErrorState message={listState.message} />}
      {listState.status === "success" && pages.length === 0 && (
        <p className="px-1 py-2 text-sm text-muted-foreground">No matching pages.</p>
      )}
      {listState.status === "success" && pages.length > 0 && (
        <ul aria-label="Pages" className="flex flex-col gap-1">
          {pages.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                onClick={() => onSelect(page)}
              >
                {page.title || "Untitled"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
