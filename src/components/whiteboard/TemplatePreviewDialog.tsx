import { useEffect, useRef } from "react";
import { ImageIcon, Link2 } from "lucide-react";
import { Button } from "../ui/Button";
import { TemplateThumbnail } from "./TemplateThumbnail";
import { PREVIEW_THUMBNAIL_MAX_DIMENSION } from "../../lib/whiteboard/thumbnailConstants";
import type { GalleryTemplate } from "../../lib/whiteboard/templateGallery";

export interface TemplatePreviewDialogProps {
  open: boolean;
  template: GalleryTemplate | null;
  onClose: () => void;
  onUse: (template: GalleryTemplate) => void;
}

const FOCUSABLE_SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

const COMPLEXITY_LABEL: Record<GalleryTemplate["complexity"], string> = {
  simple: "Simple",
  medium: "Medium",
  advanced: "Advanced",
};

/**
 * A large, read-only template preview — the real scene rendered at
 * higher resolution than a gallery card's thumbnail, plus every piece
 * of gallery metadata. Never mounts a live, editable Excalidraw editor
 * — a static image is both simpler and structurally guarantees
 * read-only (there's no editor API to misuse). Manual focus-trap/
 * Escape/backdrop-click/focus-return, the same hand-built contract
 * `ConfirmationDialog`/`SidePanel` already establish. See
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 */
export function TemplatePreviewDialog({ open, template, onClose, onUse }: TemplatePreviewDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
      dialogRef.current?.focus();
    } else {
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Captured ahead of the underlying `SidePanel`'s own
        // Escape-to-close listener (which is also bound to `document`)
        // so that closing this preview never cascades into closing the
        // gallery panel behind it — only the topmost dialog responds.
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open, onClose]);

  if (!open || !template) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-preview-title"
        tabIndex={-1}
        className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id="template-preview-title" className="text-base font-semibold">
            {template.title}
          </h2>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close preview">
            Close
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="mb-4 aspect-video w-full overflow-hidden rounded-md border border-border bg-muted">
            <TemplateThumbnail
              templateId={template.id}
              sceneJson={template.sceneJson}
              alt={`Preview of ${template.title}`}
              maxDimension={PREVIEW_THUMBNAIL_MAX_DIMENSION}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full border border-border px-2 py-0.5">{template.category}</span>
            <span className="rounded-full border border-border px-2 py-0.5">{COMPLEXITY_LABEL[template.complexity]}</span>
            <span className="rounded-full border border-border px-2 py-0.5">
              {template.origin === "built-in" ? "Built-in" : "Your template"}
            </span>
            {template.privacy?.hasLocalImages && (
              <span className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5">
                <ImageIcon aria-hidden="true" size={12} /> Contains local images
              </span>
            )}
            {template.privacy?.hasPageLinks && (
              <span className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5">
                <Link2 aria-hidden="true" size={12} /> Contains page links
              </span>
            )}
          </div>

          {template.description && <p className="mt-3 text-sm text-foreground">{template.description}</p>}

          {template.bestFor && (
            <p className="mt-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Best for: </span>
              {template.bestFor}
            </p>
          )}

          {template.includedSections.length > 0 && (
            <div className="mt-3">
              <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Included sections</h3>
              <ul className="flex flex-wrap gap-1.5">
                {template.includedSections.map((section) => (
                  <li key={section} className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
                    {section}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <Button type="button" variant="primary" onClick={() => onUse(template)}>
            Use Template
          </Button>
        </div>
      </div>
    </div>
  );
}
