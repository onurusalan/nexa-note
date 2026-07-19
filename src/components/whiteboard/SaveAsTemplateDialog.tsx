import { useEffect, useState } from "react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { TEMPLATE_CATEGORIES } from "../../lib/whiteboard/templates";
import { scanSceneForPrivacyConcerns } from "../../lib/whiteboard/templatePrivacyScan";

export interface SaveAsTemplateSubmission {
  title: string;
  description: string;
  category: string;
  keepPageLinks: boolean;
  keepLocalImages: boolean;
}

export interface SaveAsTemplateDialogProps {
  open: boolean;
  /** The source whiteboard's own title, used to prefill the template name. */
  sourceTitle: string;
  /** The source whiteboard's current `scene_json`, scanned for page links/local images. */
  sceneJson: string;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (submission: SaveAsTemplateSubmission) => void;
}

/**
 * Name/description/category form for "Save as template" — plus, only
 * when the scanned scene actually contains them, an inline warning with
 * a keep/remove choice per concern (page links, local images). See
 * docs/USER_WHITEBOARD_TEMPLATES.md "Privacy".
 */
export function SaveAsTemplateDialog({
  open,
  sourceTitle,
  sceneJson,
  isSaving,
  onCancel,
  onSave,
}: SaveAsTemplateDialogProps) {
  const [title, setTitle] = useState(sourceTitle);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>(TEMPLATE_CATEGORIES[0]);
  const [keepPageLinks, setKeepPageLinks] = useState(false);
  const [keepLocalImages, setKeepLocalImages] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(sourceTitle);
      setDescription("");
      setCategory(TEMPLATE_CATEGORIES[0]);
      setKeepPageLinks(false);
      setKeepLocalImages(false);
    }
  }, [open, sourceTitle]);

  const scan = scanSceneForPrivacyConcerns(sceneJson);
  const hasPrivacyConcerns = scan.pageLinkCount > 0 || scan.localImageCount > 0;
  const canSave = title.trim().length > 0 && !isSaving;

  return (
    <SidePanel open={open} titleId="save-as-template-title" title="Save as template" onClose={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          onSave({
            title: title.trim(),
            description: description.trim(),
            category,
            keepPageLinks,
            keepLocalImages,
          });
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="template-name" className="text-xs font-medium text-muted-foreground">
            Name
          </label>
          <input
            id="template-name"
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
            required
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="template-description" className="text-xs font-medium text-muted-foreground">
            Description (optional)
          </label>
          <textarea
            id="template-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="template-category" className="text-xs font-medium text-muted-foreground">
            Category
          </label>
          <select
            id="template-category"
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

        {hasPrivacyConcerns && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
          >
            <p className="font-medium text-foreground">
              This whiteboard contains content specific to your workspace.
            </p>
            {scan.pageLinkCount > 0 && (
              <fieldset className="flex flex-col gap-1">
                <legend className="text-xs text-muted-foreground">
                  {scan.pageLinkCount} element{scan.pageLinkCount === 1 ? "" : "s"} linked to a page in
                  this workspace. Page links won't resolve to anything meaningful elsewhere.
                </legend>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="page-links"
                    checked={!keepPageLinks}
                    onChange={() => setKeepPageLinks(false)}
                  />
                  Remove page links (recommended)
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="page-links"
                    checked={keepPageLinks}
                    onChange={() => setKeepPageLinks(true)}
                  />
                  Keep page links
                </label>
              </fieldset>
            )}
            {scan.localImageCount > 0 && (
              <fieldset className="flex flex-col gap-1">
                <legend className="text-xs text-muted-foreground">
                  {scan.localImageCount} local image{scan.localImageCount === 1 ? "" : "s"} pasted into
                  this whiteboard.
                </legend>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="local-images"
                    checked={!keepLocalImages}
                    onChange={() => setKeepLocalImages(false)}
                  />
                  Remove images
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name="local-images"
                    checked={keepLocalImages}
                    onChange={() => setKeepLocalImages(true)}
                  />
                  Keep images (copied into the template)
                </label>
              </fieldset>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            {isSaving ? "Saving…" : "Save template"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
