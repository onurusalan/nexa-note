import { useRef } from "react";
import { List } from "lucide-react";
import type { UseTableOfContentsResult } from "../../hooks/useTableOfContents";

/**
 * A collapsible panel listing the current page's H1-H3 headings,
 * derived live from the document — never stored. Clicking (or
 * activating via keyboard) an entry scrolls to and focuses that
 * heading. See docs/TABLE_OF_CONTENTS.md.
 */
export function TableOfContentsPanel({
  state,
  open,
}: {
  state: UseTableOfContentsResult;
  open: boolean;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  if (!open) return null;

  if (state.entries.length === 0) {
    return (
      <nav aria-label="Table of contents" className="mb-2 rounded-lg border border-border p-3 text-xs text-muted-foreground">
        <div className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
          <List aria-hidden="true" size={14} />
          Table of contents
        </div>
        No headings yet — add a heading to see it listed here.
      </nav>
    );
  }

  return (
    <nav aria-label="Table of contents" className="mb-2 rounded-lg border border-border p-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
        <List aria-hidden="true" size={14} />
        Table of contents
      </div>
      <ul ref={listRef} className="flex flex-col gap-0.5 text-sm">
        {state.entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => state.goToHeading(entry.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const items = listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-toc-entry]");
                  if (!items || items.length === 0) return;
                  const currentIndex = Array.from(items).indexOf(event.currentTarget);
                  const delta = event.key === "ArrowDown" ? 1 : -1;
                  const nextIndex = (currentIndex + delta + items.length) % items.length;
                  items[nextIndex]?.focus();
                }
              }}
              data-toc-entry
              style={{ paddingLeft: `${(entry.level - 1) * 12}px` }}
              className="block w-full truncate rounded px-1.5 py-1 text-left text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground focus-visible:outline-none"
              title={entry.text}
            >
              {entry.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
