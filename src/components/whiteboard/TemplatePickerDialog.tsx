import { SidePanel } from "../ui/SidePanel";
import { WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "../../lib/whiteboard/templates";

/**
 * Lists the small, curated set of built-in whiteboard templates (see
 * `src/lib/whiteboard/templates.ts`) — mirrors `WhiteboardPickerDialog`'s
 * shape. No search box: 5 items don't need one.
 */
export function TemplatePickerDialog({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (template: WhiteboardTemplate) => void;
}) {
  return (
    <SidePanel open={open} titleId="template-picker-title" title="New from template" onClose={onClose}>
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
