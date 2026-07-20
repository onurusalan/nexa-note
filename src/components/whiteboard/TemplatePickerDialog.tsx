import { useEffect, useMemo, useState } from "react";
import { Copy, Download, Eye, Pencil, Trash2 } from "lucide-react";
import { SidePanel } from "../ui/SidePanel";
import { IconButton } from "../ui/IconButton";
import { TemplateThumbnail } from "./TemplateThumbnail";
import { TemplatePreviewDialog } from "./TemplatePreviewDialog";
import { WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "../../lib/whiteboard/templates";
import type { Whiteboard } from "../../domain/whiteboard";
import {
  GALLERY_CATEGORY_ALL,
  allBuiltInGalleryTemplates,
  galleryCategoryOptions,
  searchGalleryTemplates,
  userTemplateToGalleryTemplate,
  type GalleryTemplate,
} from "../../lib/whiteboard/templateGallery";
import { pruneRecentTemplateIds, recordRecentTemplateId } from "../../lib/whiteboard/recentTemplates";
import { GALLERY_THUMBNAIL_MAX_DIMENSION } from "../../lib/whiteboard/thumbnailConstants";

const WHITEBOARD_TEMPLATES_BY_ID = new Map(WHITEBOARD_TEMPLATES.map((t) => [t.id, t]));

type GalleryTab = "built-in" | "user";

export interface TemplatePickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (template: WhiteboardTemplate) => void;
  userTemplates?: Whiteboard[];
  onSelectUserTemplate?: (template: Whiteboard) => void;
  busyTemplateId?: string | null;
  onEditTemplate?: (template: Whiteboard) => void;
  onDuplicateTemplate?: (template: Whiteboard) => void;
  onExportTemplate?: (template: Whiteboard) => void;
  onRequestDeleteTemplate?: (template: Whiteboard) => void;
}

/**
 * Phase 9 — the professional template gallery, opened from "New from
 * template". Built-in/My Templates tabs, search, category filter,
 * real scene thumbnails, a full read-only preview, and a bounded
 * Recently Used list — replacing the original plain text-list picker.
 * User-template management (rename/duplicate/export/delete) reuses
 * the exact same handlers/state `WhiteboardsHomeView` already owns via
 * `useUserTemplates()` — passed down as props rather than
 * reimplemented here. See docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 *
 * **Accessibility contract preserved from the previous picker**: the
 * built-in section is still a real `role="list"` labeled "Whiteboard
 * templates", and every card's primary action is still a single
 * `<button>` whose accessible name contains the template's title
 * (`aria-label="Use {title} template"`) — every existing e2e spec that
 * does `templateList.getByRole("button", { name: /template title/i })`
 * still resolves to exactly one match. The new Preview/Rename/
 * Duplicate/Export/Delete buttons deliberately carry *generic* labels
 * (never the template title) specifically so they never collide with
 * that name-based lookup.
 */
export function TemplatePickerDialog({
  open,
  onClose,
  onSelect,
  userTemplates = [],
  onSelectUserTemplate,
  busyTemplateId = null,
  onEditTemplate,
  onDuplicateTemplate,
  onExportTemplate,
  onRequestDeleteTemplate,
}: TemplatePickerDialogProps) {
  const [tab, setTab] = useState<GalleryTab>("built-in");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>(GALLERY_CATEGORY_ALL);
  const [previewTemplate, setPreviewTemplate] = useState<GalleryTemplate | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  const builtInGallery = useMemo(() => allBuiltInGalleryTemplates(), []);
  const userGallery = useMemo(() => userTemplates.map(userTemplateToGalleryTemplate), [userTemplates]);
  const byId = useMemo(() => {
    const map = new Map<string, GalleryTemplate>();
    for (const t of builtInGallery) map.set(t.id, t);
    for (const t of userGallery) map.set(t.id, t);
    return map;
  }, [builtInGallery, userGallery]);

  useEffect(() => {
    if (!open) return;
    setRecentIds(pruneRecentTemplateIds(new Set(byId.keys())));
  }, [open, byId]);

  const activeGallery = tab === "built-in" ? builtInGallery : userGallery;
  const filtered = useMemo(() => searchGalleryTemplates(activeGallery, search, category), [activeGallery, search, category]);
  const showRecent = search.trim().length === 0 && category === GALLERY_CATEGORY_ALL;
  const recentInActiveTab = useMemo(
    () => (showRecent ? recentIds.map((id) => byId.get(id)).filter((t): t is GalleryTemplate => !!t && t.origin === tab) : []),
    [showRecent, recentIds, byId, tab],
  );

  function handleUse(template: GalleryTemplate) {
    setRecentIds(recordRecentTemplateId(template.id));
    if (template.origin === "built-in") {
      const source = WHITEBOARD_TEMPLATES_BY_ID.get(template.id);
      if (source) onSelect(source);
    } else {
      const source = userTemplates.find((t) => t.id === template.id);
      if (source) onSelectUserTemplate?.(source);
    }
  }

  return (
    <>
      <SidePanel open={open} titleId="template-picker-title" title="New from template" onClose={onClose}>
        <div className="mb-3 flex flex-col gap-2">
          <div role="tablist" aria-label="Template source" className="flex gap-1 border-b border-border">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "built-in"}
              className={`px-3 py-1.5 text-sm ${tab === "built-in" ? "border-b-2 border-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setTab("built-in")}
            >
              Built-in Templates
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "user"}
              className={`px-3 py-1.5 text-sm ${tab === "user" ? "border-b-2 border-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setTab("user")}
            >
              My Templates ({userTemplates.length})
            </button>
          </div>

          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tab === "built-in" ? "Search built-in templates…" : "Search your templates…"}
            aria-label={tab === "built-in" ? "Search built-in templates" : "Search your templates"}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          />
          <div role="radiogroup" aria-label="Filter by category" className="flex flex-wrap gap-1.5">
            {galleryCategoryOptions().map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => setCategory(c)}
                className={`rounded-full border border-border px-2.5 py-1 text-xs ${category === c ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {recentInActiveTab.length > 0 && (
          <div className="mb-4">
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Recently used</h3>
            <ul aria-label="Recently used templates" className="grid grid-cols-2 gap-2">
              {recentInActiveTab.map((template) => (
                <GalleryCard
                  key={`recent-${template.id}`}
                  template={template}
                  compact
                  onUse={() => handleUse(template)}
                  onPreview={() => setPreviewTemplate(template)}
                />
              ))}
            </ul>
          </div>
        )}

        {tab === "built-in" ? (
          <>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Built-in templates</h3>
            {filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground">No templates match your search.</p>
            ) : (
              <ul aria-label="Whiteboard templates" className="grid grid-cols-2 gap-2">
                {filtered.map((template) => (
                  <GalleryCard
                    key={template.id}
                    template={template}
                    onUse={() => handleUse(template)}
                    onPreview={() => setPreviewTemplate(template)}
                  />
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            {userTemplates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                You haven't saved any templates yet. Open a whiteboard and choose "Save as template" to create one.
              </p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground">No templates match your search.</p>
            ) : (
              <ul aria-label="Your templates" className="grid grid-cols-2 gap-2">
                {filtered.map((template) => {
                  const source = userTemplates.find((t) => t.id === template.id);
                  return (
                    <GalleryCard
                      key={template.id}
                      template={template}
                      busy={busyTemplateId === template.id}
                      onUse={() => handleUse(template)}
                      onPreview={() => setPreviewTemplate(template)}
                      onEdit={source && onEditTemplate ? () => onEditTemplate(source) : undefined}
                      onDuplicate={source && onDuplicateTemplate ? () => onDuplicateTemplate(source) : undefined}
                      onExport={source && onExportTemplate ? () => onExportTemplate(source) : undefined}
                      onRequestDelete={source && onRequestDeleteTemplate ? () => onRequestDeleteTemplate(source) : undefined}
                    />
                  );
                })}
              </ul>
            )}
          </>
        )}
      </SidePanel>

      <TemplatePreviewDialog
        open={previewTemplate !== null}
        template={previewTemplate}
        onClose={() => setPreviewTemplate(null)}
        onUse={(template) => {
          setPreviewTemplate(null);
          handleUse(template);
        }}
      />
    </>
  );
}

function GalleryCard({
  template,
  busy = false,
  compact = false,
  onUse,
  onPreview,
  onEdit,
  onDuplicate,
  onExport,
  onRequestDelete,
}: {
  template: GalleryTemplate;
  busy?: boolean;
  compact?: boolean;
  onUse: () => void;
  onPreview: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onExport?: () => void;
  onRequestDelete?: () => void;
}) {
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border p-2 text-sm">
      <button
        type="button"
        className="flex w-full flex-col gap-1.5 text-left"
        onClick={onUse}
        disabled={busy}
        aria-label={`Use ${template.title} template`}
      >
        <div className={`w-full overflow-hidden rounded-md bg-muted ${compact ? "h-16" : "h-24"}`}>
          <TemplateThumbnail
            templateId={template.id}
            sceneJson={template.sceneJson}
            alt={template.title}
            maxDimension={GALLERY_THUMBNAIL_MAX_DIMENSION}
          />
        </div>
        <span className="block font-medium text-foreground">{template.title}</span>
        {!compact && template.description && <span className="block text-xs text-muted-foreground">{template.description}</span>}
        {!compact && <span className="mt-0.5 block text-xs text-muted-foreground">{template.category}</span>}
      </button>
      {!compact && (
        <div className="flex items-center justify-between">
          <IconButton label="Preview" onClick={onPreview} disabled={busy}>
            <Eye aria-hidden="true" size={14} />
          </IconButton>
          {(onEdit || onDuplicate || onExport || onRequestDelete) && (
            <div className="flex items-center gap-0.5">
              {onEdit && (
                <IconButton label="Rename" onClick={onEdit} disabled={busy}>
                  <Pencil aria-hidden="true" size={14} />
                </IconButton>
              )}
              {onDuplicate && (
                <IconButton label="Duplicate" onClick={onDuplicate} disabled={busy}>
                  <Copy aria-hidden="true" size={14} />
                </IconButton>
              )}
              {onExport && (
                <IconButton label="Export" onClick={onExport} disabled={busy}>
                  <Download aria-hidden="true" size={14} />
                </IconButton>
              )}
              {onRequestDelete && (
                <IconButton label="Delete" onClick={onRequestDelete} disabled={busy}>
                  <Trash2 aria-hidden="true" size={14} />
                </IconButton>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
