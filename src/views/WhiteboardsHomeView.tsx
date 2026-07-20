import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Copy,
  Download,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { useWhiteboards } from "../hooks/useWhiteboards";
import { useUserTemplates } from "../hooks/useUserTemplates";
import { Button } from "../components/ui/Button";
import { IconButton } from "../components/ui/IconButton";
import { LoadingState } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { TemplatePickerDialog } from "../components/whiteboard/TemplatePickerDialog";
import { EditTemplateMetadataDialog } from "../components/whiteboard/EditTemplateMetadataDialog";
import { ImportTemplateDialog } from "../components/whiteboard/ImportTemplateDialog";
import { TemplateThumbnail } from "../components/whiteboard/TemplateThumbnail";
import { GALLERY_THUMBNAIL_MAX_DIMENSION } from "../lib/whiteboard/thumbnailConstants";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { WhiteboardTemplate } from "../lib/whiteboard/templates";
import type { Whiteboard } from "../domain/whiteboard";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function WhiteboardCard({
  whiteboard,
  busy,
  onOpen,
  onToggleFavorite,
  onTrash,
}: {
  whiteboard: Whiteboard;
  busy: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onTrash: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <button type="button" className="flex flex-col items-start gap-1 text-left" onClick={onOpen}>
        <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
          {whiteboard.thumbnailDataUrl ? (
            <img
              src={whiteboard.thumbnailDataUrl}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          ) : (
            <LayoutGrid aria-hidden="true" size={28} />
          )}
        </div>
        <span className="mt-1 font-medium text-foreground">{whiteboard.title}</span>
        <span className="text-xs text-muted-foreground">Updated {formatDate(whiteboard.updatedAt)}</span>
      </button>
      <div className="flex items-center justify-between">
        <IconButton
          label={whiteboard.isFavorite ? "Remove from favorites" : "Add to favorites"}
          onClick={onToggleFavorite}
          disabled={busy}
        >
          <Star
            aria-hidden="true"
            size={16}
            className={whiteboard.isFavorite ? "fill-current text-amber-500" : ""}
          />
        </IconButton>
        <IconButton label="Move to Trash" onClick={onTrash} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

function TrashedWhiteboardCard({
  whiteboard,
  busy,
  onRestore,
  onRequestDelete,
}: {
  whiteboard: Whiteboard;
  busy: boolean;
  onRestore: () => void;
  onRequestDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
        {whiteboard.thumbnailDataUrl ? (
          <img
            src={whiteboard.thumbnailDataUrl}
            alt=""
            className="h-full w-full object-contain"
            draggable={false}
          />
        ) : (
          <LayoutGrid aria-hidden="true" size={28} />
        )}
      </div>
      <span className="mt-1 font-medium text-foreground">{whiteboard.title}</span>
      <span className="text-xs text-muted-foreground">
        Trashed {whiteboard.trashedAt ? formatDate(whiteboard.trashedAt) : ""}
      </span>
      <div className="flex items-center justify-between">
        <Button size="sm" variant="secondary" onClick={onRestore} disabled={busy}>
          <RotateCcw aria-hidden="true" size={14} className="mr-1" />
          Restore
        </Button>
        <IconButton label="Delete permanently" onClick={onRequestDelete} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

function TemplateCard({
  template,
  busy,
  onUse,
  onEdit,
  onDuplicate,
  onExport,
  onRequestDelete,
}: {
  template: Whiteboard;
  busy: boolean;
  onUse: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onRequestDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <button type="button" className="flex flex-col items-start gap-1 text-left" onClick={onUse}>
        <div className="flex h-24 w-full items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
          {template.thumbnailDataUrl ? (
            <img
              src={template.thumbnailDataUrl}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          ) : (
            <TemplateThumbnail
              templateId={template.id}
              sceneJson={template.sceneJson}
              alt={template.title}
              maxDimension={GALLERY_THUMBNAIL_MAX_DIMENSION}
            />
          )}
        </div>
        <span className="mt-1 font-medium text-foreground">{template.title}</span>
        {template.templateCategory && (
          <span className="text-xs text-muted-foreground">{template.templateCategory}</span>
        )}
        {template.templateDescription && (
          <span className="text-xs text-muted-foreground">{template.templateDescription}</span>
        )}
      </button>
      <div className="flex items-center justify-between">
        <IconButton label="Edit template" onClick={onEdit} disabled={busy}>
          <Pencil aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Duplicate template" onClick={onDuplicate} disabled={busy}>
          <Copy aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Export template" onClick={onExport} disabled={busy}>
          <Download aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Delete template" onClick={onRequestDelete} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

type Tab = "boards" | "templates" | "trash";

/**
 * `/whiteboards` — offline Miro-like whiteboard home: recent
 * whiteboards, favorites, create new, and a Trash tab (restore /
 * permanent delete). Templates/embedded blocks are not yet implemented
 * — see docs/WHITEBOARD_ARCHITECTURE.md "Known Gaps".
 */
export function WhiteboardsHomeView() {
  const navigate = useNavigate();
  const {
    listState,
    favoritesState,
    trashState,
    isCreating,
    createError,
    createWhiteboard,
    busyWhiteboardId,
    actionError,
    toggleFavorite,
    moveToTrash,
    restoreFromTrash,
    deletePermanently,
  } = useWhiteboards();
  const [tab, setTab] = useState<Tab>("boards");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);

  const {
    listState: templatesListState,
    reload: reloadTemplates,
    busyTemplateId,
    actionError: templateActionError,
    updateMetadata: updateTemplateMetadata,
    duplicate: duplicateTemplate,
    deletePermanently: deleteTemplatePermanently,
    createFromTemplate,
  } = useUserTemplates();
  const [templateSearch, setTemplateSearch] = useState("");
  const [pendingDeleteTemplateId, setPendingDeleteTemplateId] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<Whiteboard | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importedSceneJson, setImportedSceneJson] = useState<string | null>(null);
  const [importSuggestedTitle, setImportSuggestedTitle] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [isSavingImport, setIsSavingImport] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const whiteboardRepository = useWhiteboardRepository();

  async function handleCreate() {
    const board = await createWhiteboard();
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  async function handleUseTemplate(template: WhiteboardTemplate) {
    setTemplatePickerOpen(false);
    const board = await createWhiteboard(template.title, template.sceneJson);
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  async function handleUseUserTemplate(template: Whiteboard) {
    setTemplatePickerOpen(false);
    const board = await createFromTemplate(template.id);
    if (board) navigate(`/whiteboards/${board.id}`);
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteId) return;
    await deletePermanently(pendingDeleteId);
    setPendingDeleteId(null);
  }

  async function handleConfirmDeleteTemplate() {
    if (!pendingDeleteTemplateId) return;
    await deleteTemplatePermanently(pendingDeleteTemplateId);
    setPendingDeleteTemplateId(null);
  }

  async function handleSaveEditTemplate(submission: {
    title: string;
    description: string | null;
    category: string | null;
  }) {
    if (!editingTemplate) return;
    setIsSavingEdit(true);
    try {
      await updateTemplateMetadata(editingTemplate.id, submission);
      setEditingTemplate(null);
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleExportTemplate(template: Whiteboard) {
    const { exportSceneJsonAsExcalidrawFile } = await import("../lib/whiteboard/whiteboardExportImport");
    exportSceneJsonAsExcalidrawFile(template.sceneJson, template.title);
  }

  async function handleImportFileSelected(file: File) {
    setImportError(null);
    const { importWhiteboardFile } = await import("../lib/whiteboard/whiteboardExportImport");
    const result = await importWhiteboardFile(file);
    if (result.status === "too_large") {
      setImportError("This file is too large to import.");
      return;
    }
    if (result.status === "invalid") {
      setImportError("This file isn't a valid whiteboard export.");
      return;
    }
    // Images embedded in an imported file are never carried over — see
    // `ImportTemplateDialog`'s doc comment for why (no `whiteboard_files`
    // source to duplicate a real attachment file from).
    const sceneJson = JSON.stringify({
      type: "excalidraw",
      version: 2,
      elements: result.scene.elements,
      appState: {},
      files: {},
    });
    setImportedSceneJson(sceneJson);
    setImportSuggestedTitle(file.name.replace(/\.excalidraw$/i, "").replace(/\.json$/i, ""));
    setImportDialogOpen(true);
  }

  async function handleSaveImportedTemplate(submission: {
    title: string;
    description: string;
    category: string;
    keepPageLinks: boolean;
  }) {
    if (!importedSceneJson) return;
    setIsSavingImport(true);
    setImportError(null);
    try {
      const { stripPageLinks } = await import("../lib/whiteboard/templatePrivacyScan");
      const sceneJson = submission.keepPageLinks
        ? importedSceneJson
        : stripPageLinks(importedSceneJson);
      await whiteboardRepository.saveWhiteboardAsTemplate({
        title: submission.title,
        description: submission.description.length > 0 ? submission.description : null,
        category: submission.category,
        sceneJson,
        duplicateFilesFrom: null,
      });
      setImportDialogOpen(false);
      setImportedSceneJson(null);
      setTab("templates");
      reloadTemplates();
    } catch (error) {
      logDevError("WhiteboardsHomeView.saveImportedTemplate", error);
      setImportError(toUserMessage(error));
    } finally {
      setIsSavingImport(false);
    }
  }

  const whiteboards = listState.status === "success" ? listState.data : [];
  const favorites = favoritesState.status === "success" ? favoritesState.data : [];
  const trashed = trashState.status === "success" ? trashState.data : [];
  const userTemplates = templatesListState.status === "success" ? templatesListState.data : [];
  const filteredTemplates = useMemo(() => {
    const query = templateSearch.trim().toLowerCase();
    if (!query) return userTemplates;
    return userTemplates.filter(
      (t) =>
        t.title.toLowerCase().includes(query) ||
        (t.templateCategory ?? "").toLowerCase().includes(query) ||
        (t.templateDescription ?? "").toLowerCase().includes(query),
    );
  }, [userTemplates, templateSearch]);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-foreground">Whiteboards</h1>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setTemplatePickerOpen(true)} disabled={isCreating}>
            <Sparkles aria-hidden="true" size={16} className="mr-1.5" />
            New from template
          </Button>
          <Button onClick={() => void handleCreate()} disabled={isCreating}>
            <Plus aria-hidden="true" size={16} className="mr-1.5" />
            {isCreating ? "Creating…" : "New whiteboard"}
          </Button>
        </div>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Infinite offline canvases for diagrams, planning, and brainstorming — fully local, never
        synced.
      </p>

      <div role="tablist" aria-label="Whiteboards sections" className="mb-6 flex gap-1 border-b border-border">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "boards"}
          className={`px-3 py-2 text-sm ${
            tab === "boards"
              ? "border-b-2 border-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setTab("boards")}
        >
          Boards
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "templates"}
          className={`px-3 py-2 text-sm ${
            tab === "templates"
              ? "border-b-2 border-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setTab("templates")}
        >
          Templates
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "trash"}
          className={`px-3 py-2 text-sm ${
            tab === "trash"
              ? "border-b-2 border-accent font-medium text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
          onClick={() => setTab("trash")}
        >
          Trash
        </button>
      </div>

      {createError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {createError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {actionError}
        </p>
      )}

      {tab === "boards" && (
        <div role="tabpanel" aria-label="Boards">
          {favorites.length > 0 && (
            <div className="mb-6">
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Favorites
              </h2>
              <ul
                aria-label="Favorite whiteboards"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              >
                {favorites.map((board) => (
                  <WhiteboardCard
                    key={board.id}
                    whiteboard={board}
                    busy={busyWhiteboardId === board.id}
                    onOpen={() => navigate(`/whiteboards/${board.id}`)}
                    onToggleFavorite={() => void toggleFavorite(board.id, !board.isFavorite)}
                    onTrash={() => void moveToTrash(board.id)}
                  />
                ))}
              </ul>
            </div>
          )}

          <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            All whiteboards
          </h2>
          {listState.status === "loading" && <LoadingState label="Loading whiteboards…" />}
          {listState.status === "error" && <ErrorState message={listState.message} />}
          {listState.status === "success" && whiteboards.length === 0 && (
            <EmptyState
              title="No whiteboards yet"
              description="Create your first whiteboard to start diagramming, planning, or brainstorming."
            />
          )}
          {listState.status === "success" && whiteboards.length > 0 && (
            <ul aria-label="Whiteboards" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {whiteboards.map((board) => (
                <WhiteboardCard
                  key={board.id}
                  whiteboard={board}
                  busy={busyWhiteboardId === board.id}
                  onOpen={() => navigate(`/whiteboards/${board.id}`)}
                  onToggleFavorite={() => void toggleFavorite(board.id, !board.isFavorite)}
                  onTrash={() => void moveToTrash(board.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "templates" && (
        <div role="tabpanel" aria-label="Templates">
          <div className="mb-4 flex items-center gap-2">
            <input
              type="text"
              value={templateSearch}
              onChange={(event) => setTemplateSearch(event.target.value)}
              placeholder="Search templates by name, category, or description…"
              aria-label="Search templates"
              className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-sm"
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".excalidraw,.json,application/json"
              style={{ display: "none" }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void handleImportFileSelected(file);
              }}
            />
            <Button variant="secondary" onClick={() => importInputRef.current?.click()}>
              <Upload aria-hidden="true" size={16} className="mr-1.5" />
              Import template
            </Button>
          </div>

          {importError && (
            <p role="alert" className="mb-4 text-sm text-destructive">
              {importError}
            </p>
          )}
          {templateActionError && (
            <p role="alert" className="mb-4 text-sm text-destructive">
              {templateActionError}
            </p>
          )}

          {templatesListState.status === "loading" && <LoadingState label="Loading templates…" />}
          {templatesListState.status === "error" && <ErrorState message={templatesListState.message} />}
          {templatesListState.status === "success" && userTemplates.length === 0 && (
            <EmptyState
              title="No saved templates yet"
              description="Open a whiteboard and choose Save as template, or import an .excalidraw file, to build your own reusable starting points."
            />
          )}
          {templatesListState.status === "success" &&
            userTemplates.length > 0 &&
            filteredTemplates.length === 0 && (
              <EmptyState title="No templates match your search" description="Try a different search term." />
            )}
          {filteredTemplates.length > 0 && (
            <ul aria-label="Your templates" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredTemplates.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  busy={busyTemplateId === template.id}
                  onUse={() => void handleUseUserTemplate(template)}
                  onEdit={() => setEditingTemplate(template)}
                  onDuplicate={() => void duplicateTemplate(template.id)}
                  onExport={() => void handleExportTemplate(template)}
                  onRequestDelete={() => setPendingDeleteTemplateId(template.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "trash" && (
        <div role="tabpanel" aria-label="Trash">
          {trashState.status === "loading" && <LoadingState label="Loading Trash…" />}
          {trashState.status === "error" && <ErrorState message={trashState.message} />}
          {trashState.status === "success" && trashed.length === 0 && (
            <EmptyState
              title="Whiteboard Trash is empty"
              description="Whiteboards you move to Trash will appear here until restored or permanently deleted."
            />
          )}
          {trashState.status === "success" && trashed.length > 0 && (
            <ul aria-label="Trashed whiteboards" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {trashed.map((board) => (
                <TrashedWhiteboardCard
                  key={board.id}
                  whiteboard={board}
                  busy={busyWhiteboardId === board.id}
                  onRestore={() => void restoreFromTrash(board.id)}
                  onRequestDelete={() => setPendingDeleteId(board.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={pendingDeleteId !== null}
        title="Permanently delete this whiteboard?"
        description="This deletes the whiteboard and all of its revisions. This cannot be undone."
        confirmLabel="Delete permanently"
        destructive
        isConfirming={busyWhiteboardId === pendingDeleteId}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />

      <ConfirmationDialog
        open={pendingDeleteTemplateId !== null}
        title="Delete this template?"
        description="This permanently deletes the template. Whiteboards already created from it are not affected."
        confirmLabel="Delete template"
        destructive
        isConfirming={busyTemplateId === pendingDeleteTemplateId}
        onConfirm={() => void handleConfirmDeleteTemplate()}
        onCancel={() => setPendingDeleteTemplateId(null)}
      />

      <TemplatePickerDialog
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
        onSelect={(template) => void handleUseTemplate(template)}
        userTemplates={userTemplates}
        onSelectUserTemplate={(template) => void handleUseUserTemplate(template)}
        busyTemplateId={busyTemplateId}
        onEditTemplate={(template) => setEditingTemplate(template)}
        onDuplicateTemplate={(template) => void duplicateTemplate(template.id)}
        onExportTemplate={(template) => void handleExportTemplate(template)}
        onRequestDeleteTemplate={(template) => setPendingDeleteTemplateId(template.id)}
      />

      <EditTemplateMetadataDialog
        template={editingTemplate}
        isSaving={isSavingEdit}
        onCancel={() => setEditingTemplate(null)}
        onSave={(submission) => void handleSaveEditTemplate(submission)}
      />

      <ImportTemplateDialog
        open={importDialogOpen}
        suggestedTitle={importSuggestedTitle}
        sceneJson={importedSceneJson ?? "{}"}
        isSaving={isSavingImport}
        onCancel={() => {
          setImportDialogOpen(false);
          setImportedSceneJson(null);
        }}
        onSave={(submission) => void handleSaveImportedTemplate(submission)}
      />
    </div>
  );
}
