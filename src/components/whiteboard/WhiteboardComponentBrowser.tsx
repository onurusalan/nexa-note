import { useMemo, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import {
  COMPONENT_CATEGORIES,
  searchComponents,
  type ComponentCategory,
  type WhiteboardComponentDefinition,
} from "../../lib/whiteboard/whiteboardComponents";

export interface WhiteboardComponentBrowserProps {
  open: boolean;
  recentlyUsedIds: readonly string[];
  onClose: () => void;
  onInsert: (definition: WhiteboardComponentDefinition) => void;
}

/**
 * Phase 7 — the reusable component library's browser. A search +
 * category filter over a static list (no live Excalidraw preview per
 * item — see docs/WHITEBOARD_COMPONENTS.md for why that matters for
 * performance). Each result shows a compact text preview (name,
 * description, category) rather than a rendered thumbnail; a real
 * visual preview is Phase 9's concern (template gallery), which this
 * phase deliberately doesn't duplicate ahead of time.
 */
export function WhiteboardComponentBrowser({ open, recentlyUsedIds, onClose, onInsert }: WhiteboardComponentBrowserProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ComponentCategory | "all">("all");

  const results = useMemo(() => searchComponents(query, category), [query, category]);
  const recent = useMemo(
    () => recentlyUsedIds.map((id) => results.find((c) => c.id === id)).filter((c): c is WhiteboardComponentDefinition => !!c),
    [recentlyUsedIds, results],
  );

  return (
    <SidePanel open={open} titleId="whiteboard-components-title" title="Components" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <input
          type="search"
          aria-label="Search components"
          placeholder="Search components…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="w-full rounded-md border border-border px-3 py-1.5 text-sm"
        />
        <div role="radiogroup" aria-label="Component category" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="radio"
            aria-checked={category === "all"}
            onClick={() => setCategory("all")}
            className={`rounded-full border border-border px-2.5 py-1 text-xs ${category === "all" ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            All
          </button>
          {COMPONENT_CATEGORIES.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={category === key}
              onClick={() => setCategory(key)}
              className={`rounded-full border border-border px-2.5 py-1 text-xs ${category === key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {recent.length > 0 && !query && category === "all" && (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">Recently used</h3>
            {recent.map((c) => (
              <ComponentRow key={`recent-${c.id}`} component={c} onInsert={onInsert} />
            ))}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          {results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No components match your search.</p>
          ) : (
            results.map((c) => <ComponentRow key={c.id} component={c} onInsert={onInsert} />)
          )}
        </div>
      </div>
    </SidePanel>
  );
}

function ComponentRow({
  component,
  onInsert,
}: {
  component: WhiteboardComponentDefinition;
  onInsert: (definition: WhiteboardComponentDefinition) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-border p-2">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">{component.name}</p>
        <p className="truncate text-xs text-muted-foreground">{component.description}</p>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={() => onInsert(component)}>
        Insert
      </Button>
    </div>
  );
}
