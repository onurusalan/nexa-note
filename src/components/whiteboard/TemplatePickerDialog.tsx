import { useMemo, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { TEMPLATE_CATEGORIES, WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "../../lib/whiteboard/templates";
import type { Whiteboard } from "../../domain/whiteboard";

/**
 * Lists the built-in whiteboard template gallery (20 templates as of
 * Phase 13 — see `src/lib/whiteboard/templates.ts`) alongside any
 * user-saved templates (Phase 12) — mirrors `WhiteboardPickerDialog`'s
 * shape. A search box + category filter (added in Phase 13, once the
 * gallery grew past what a single unfiltered list could stay
 * skimmable for) apply to the built-in section; user templates get
 * their own labeled section, shown only when at least one exists.
 */
export function TemplatePickerDialog({
  open,
  onClose,
  onSelect,
  userTemplates = [],
  onSelectUserTemplate,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (template: WhiteboardTemplate) => void;
  userTemplates?: Whiteboard[];
  onSelectUserTemplate?: (template: Whiteboard) => void;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("All");

  const filteredBuiltIn = useMemo(() => {
    const query = search.trim().toLowerCase();
    return WHITEBOARD_TEMPLATES.filter((template) => {
      const matchesCategory = category === "All" || template.category === category;
      const matchesQuery =
        query.length === 0 ||
        template.title.toLowerCase().includes(query) ||
        template.description.toLowerCase().includes(query);
      return matchesCategory && matchesQuery;
    });
  }, [search, category]);

  return (
    <SidePanel open={open} titleId="template-picker-title" title="New from template" onClose={onClose}>
      {userTemplates.length > 0 && (
        <>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Your templates
          </h3>
          <ul aria-label="Your templates" className="mb-4 flex flex-col gap-2">
            {userTemplates.map((template) => (
              <li key={template.id}>
                <button
                  type="button"
                  className="w-full rounded-lg border border-border p-3 text-left hover:bg-muted"
                  onClick={() => onSelectUserTemplate?.(template)}
                >
                  <div className="font-medium text-foreground">{template.title}</div>
                  {template.templateDescription && (
                    <div className="text-xs text-muted-foreground">{template.templateDescription}</div>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Built-in templates
          </h3>
        </>
      )}

      <div className="mb-3 flex flex-col gap-2">
        <input
          type="text"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search templates…"
          aria-label="Search built-in templates"
          className="h-8 rounded-md border border-border bg-background px-2 text-sm"
        />
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          aria-label="Filter by category"
          className="h-8 rounded-md border border-border bg-background px-2 text-sm"
        >
          <option value="All">All categories</option>
          {TEMPLATE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {filteredBuiltIn.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates match your search.</p>
      ) : (
        <ul aria-label="Whiteboard templates" className="flex flex-col gap-2">
          {filteredBuiltIn.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                className="w-full rounded-lg border border-border p-3 text-left hover:bg-muted"
                onClick={() => onSelect(template)}
              >
                <div className="font-medium text-foreground">{template.title}</div>
                <div className="text-xs text-muted-foreground">{template.description}</div>
                <div className="mt-1 text-xs text-muted-foreground">{template.category}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
