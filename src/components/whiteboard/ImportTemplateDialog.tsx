import { useEffect, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { TEMPLATE_CATEGORIES } from "../../lib/whiteboard/templates";
import { scanSceneForPrivacyConcerns } from "../../lib/whiteboard/templatePrivacyScan";

export interface ImportTemplateSubmission {
  title: string;
  description: string;
  category: string;
  keepPageLinks: boolean;
}

export interface ImportTemplateDialogProps {
  open: boolean;
  suggestedTitle: string;
  sceneJson: string;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (submission: ImportTemplateSubmission) => void;
}

/**
 * Name/description/category form for importing an `.excalidraw` file as
 * a new template. Like `SaveAsTemplateDialog`, scans for page links —
 * but local images are **always** stripped on import (not a user
 * choice): an imported file's images live only in Excalidraw's own
 * `BinaryFiles` map, never in `whiteboard_files`, so there is no
 * `duplicateFilesFrom` whiteboard id to copy a real attachment file
 * from — keeping them would mean silently-broken image elements. See
 * docs/USER_WHITEBOARD_TEMPLATES.md "Known Gaps".
 */
export function ImportTemplateDialog({
  open,
  suggestedTitle,
  sceneJson,
  isSaving,
  onCancel,
  onSave,
}: ImportTemplateDialogProps) {
  const [title, setTitle] = useState(suggestedTitle);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>(TEMPLATE_CATEGORIES[0]);
  const [keepPageLinks, setKeepPageLinks] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(suggestedTitle);
      setDescription("");
      setCategory(TEMPLATE_CATEGORIES[0]);
      setKeepPageLinks(false);
    }
  }, [open, suggestedTitle]);

  const scan = scanSceneForPrivacyConcerns(sceneJson);
  const canSave = title.trim().length > 0 && !isSaving;

  return (
    <SidePanel open={open} titleId="import-template-title" title="Import template" onClose={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          onSave({ title: title.trim(), description: description.trim(), category, keepPageLinks });
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="import-template-name" className="text-xs font-medium text-muted-foreground">
            Name
          </label>
          <input
            id="import-template-name"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
            required
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="import-template-description" className="text-xs font-medium text-muted-foreground">
            Description (optional)
          </label>
          <textarea
            id="import-template-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="import-template-category" className="text-xs font-medium text-muted-foreground">
            Category
          </label>
          <select
            id="import-template-category"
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

        {scan.localImageCount > 0 && (
          <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            This file contains {scan.localImageCount} image{scan.localImageCount === 1 ? "" : "s"}. Images
            embedded in an imported file are not carried over to the template.
          </p>
        )}

        {scan.pageLinkCount > 0 && (
          <fieldset
            role="alert"
            className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
          >
            <legend className="text-xs text-muted-foreground">
              {scan.pageLinkCount} element{scan.pageLinkCount === 1 ? "" : "s"} linked to a page. These
              links won't resolve to anything meaningful on another workspace.
            </legend>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="radio"
                name="import-page-links"
                checked={!keepPageLinks}
                onChange={() => setKeepPageLinks(false)}
              />
              Remove page links (recommended)
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="radio"
                name="import-page-links"
                checked={keepPageLinks}
                onChange={() => setKeepPageLinks(true)}
              />
              Keep page links
            </label>
          </fieldset>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            {isSaving ? "Importing…" : "Import as template"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
