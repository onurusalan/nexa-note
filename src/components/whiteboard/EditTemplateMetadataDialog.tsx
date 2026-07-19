import { useEffect, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { TEMPLATE_CATEGORIES } from "../../lib/whiteboard/templates";
import type { Whiteboard } from "../../domain/whiteboard";

export interface EditTemplateMetadataSubmission {
  title: string;
  description: string | null;
  category: string | null;
}

/** Rename + edit description/category for an existing user-saved template. Never touches `scene_json`. */
export function EditTemplateMetadataDialog({
  template,
  isSaving,
  onCancel,
  onSave,
}: {
  template: Whiteboard | null;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (submission: EditTemplateMetadataSubmission) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>(TEMPLATE_CATEGORIES[0]);

  useEffect(() => {
    if (template) {
      setTitle(template.title);
      setDescription(template.templateDescription ?? "");
      setCategory(template.templateCategory ?? TEMPLATE_CATEGORIES[0]);
    }
  }, [template]);

  const canSave = title.trim().length > 0 && !isSaving;

  return (
    <SidePanel
      open={template !== null}
      titleId="edit-template-title"
      title="Edit template"
      onClose={onCancel}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          onSave({
            title: title.trim(),
            description: description.trim().length > 0 ? description.trim() : null,
            category,
          });
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-template-name" className="text-xs font-medium text-muted-foreground">
            Name
          </label>
          <input
            id="edit-template-name"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
            required
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-template-description" className="text-xs font-medium text-muted-foreground">
            Description (optional)
          </label>
          <textarea
            id="edit-template-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-template-category" className="text-xs font-medium text-muted-foreground">
            Category
          </label>
          <select
            id="edit-template-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          >
            {TEMPLATE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
