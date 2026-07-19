import { SidePanel } from "../ui/SidePanel";
import { WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "../../lib/whiteboard/templates";
import type { Whiteboard } from "../../domain/whiteboard";

/**
 * Lists the small, curated set of built-in whiteboard templates (see
 * `src/lib/whiteboard/templates.ts`) alongside any user-saved templates
 * (Phase 12) — mirrors `WhiteboardPickerDialog`'s shape. No search box
 * for the built-in section (5 items don't need one); user templates get
 * their own labeled section only when at least one exists.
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
      <ul aria-label="Whiteboard templates" className="flex flex-col gap-2">
        {WHITEBOARD_TEMPLATES.map((template) => (
          <li key={template.id}>
            <button
              type="button"
              className="w-full rounded-lg border border-border p-3 text-left hover:bg-muted"
              onClick={() => onSelect(template)}
            >
              <div className="font-medium text-foreground">{template.title}</div>
              <div className="text-xs text-muted-foreground">{template.description}</div>
            </button>
          </li>
        ))}
      </ul>
    </SidePanel>
  );
}
