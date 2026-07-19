import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookmarkPlus,
  Download,
  FileJson,
  Image as ImageIcon,
  Link2,
  Loader2,
  Star,
  Upload,
} from "lucide-react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { useWhiteboardAutosave } from "../hooks/useWhiteboardAutosave";
import { useThemeStore } from "../state/themeStore";
import { IconButton } from "../components/ui/IconButton";
import { ErrorState } from "../components/ui/ErrorState";
import { logDevError, toUserMessage } from "../lib/errorMessages";
// Not Excalidraw-dependent (only `usePageRepository` + generic UI), so
// safe to import statically without breaking the lazy-load guarantee
// `WhiteboardCanvas` itself relies on — see the handlers below for why
// *that* component's own dependencies must stay dynamic.
import { PageLinkPickerDialog } from "../components/whiteboard/PageLinkPickerDialog";
import {
  SaveAsTemplateDialog,
  type SaveAsTemplateSubmission,
} from "../components/whiteboard/SaveAsTemplateDialog";
import { makePageLink } from "../lib/whiteboard/pageLink";
import { loadWhiteboardFiles, persistWhiteboardImageFile } from "../lib/whiteboard/whiteboardImages";
import { stripLocalImages, stripPageLinks } from "../lib/whiteboard/templatePrivacyScan";
import { EMPTY_SCENE_JSON, type Whiteboard } from "../domain/whiteboard";
import type { Page } from "../domain/page";
import type {
  BinaryFiles,
  ExcalidrawInitialDataState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

// Lazy-loaded: Excalidraw's bundle should never be parsed on every
// NexaNote startup, only when a whiteboard is actually opened — see
// docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading".
const WhiteboardCanvas = lazy(() =>
  import("../components/whiteboard/WhiteboardCanvas").then((m) => ({ default: m.WhiteboardCanvas })),
);

function parseInitialData(sceneJson: string): ExcalidrawInitialDataState | null {
  try {
    const parsed = JSON.parse(sceneJson) as {
      elements?: unknown;
      appState?: Record<string, unknown>;
      files?: unknown;
    };
    return {
      elements: (parsed.elements as ExcalidrawInitialDataState["elements"]) ?? [],
      appState: (parsed.appState as ExcalidrawInitialDataState["appState"]) ?? {},
      files: (parsed.files as ExcalidrawInitialDataState["files"]) ?? {},
    };
  } catch {
    return null;
  }
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

/**
 * `/whiteboards/:whiteboardId` — the full-page canvas-focused
 * whiteboard editor. Loads the whiteboard's current scene once on
 * mount (Excalidraw owns all further in-canvas state itself), wires
 * `onChange` to the debounced autosave hook, and flushes any pending
 * save when navigating away.
 */
export function WhiteboardEditorView() {
  const { whiteboardId } = useParams<{ whiteboardId: string }>();
  const navigate = useNavigate();
  const whiteboardRepository = useWhiteboardRepository();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [whiteboard, setWhiteboard] = useState<Whiteboard | null>(null);
  const initialDataRef = useRef<ExcalidrawInitialDataState | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  // Tracked reactively via `onSelectionChange` rather than read fresh
  // from `apiRef.current.getAppState()` at click time — see
  // `WhiteboardCanvas`'s `onSelectionChange` doc comment for the real
  // timing issue this avoids.
  const selectedElementIdsRef = useRef<Readonly<Record<string, boolean>>>({});
  const [exportError, setExportError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [saveTemplateSceneJson, setSaveTemplateSceneJson] = useState(EMPTY_SCENE_JSON);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  // Fileids already persisted (loaded from `whiteboard_files`, or
  // persisted earlier in this session) — new ones seen in `onFilesChange`
  // are the only ones worth writing to disk again.
  const knownFileIdsRef = useRef<Set<string>>(new Set());
  const { saveStatus, notifyChange, flush } = useWhiteboardAutosave(whiteboardId ?? null);
  // NexaNote's own theme store is the single source of truth — `resolved`
  // ("light" | "dark") already accounts for the user's "system" preference
  // and OS-level changes (see src/state/themeStore.ts); Excalidraw's own
  // `theme` prop just mirrors it, never a second independent setting.
  const resolvedTheme = useThemeStore((s) => s.resolved);

  useEffect(() => {
    if (!whiteboardId) return;
    let cancelled = false;
    setState({ status: "loading" });
    whiteboardRepository
      .getWhiteboardById(whiteboardId)
      .then(async (board) => {
        if (cancelled) return;
        setWhiteboard(board);
        const parsed = parseInitialData(board.sceneJson);
        const persistedFiles = await loadWhiteboardFiles(whiteboardId, whiteboardRepository);
        if (cancelled) return;
        knownFileIdsRef.current = new Set(Object.keys(persistedFiles));
        initialDataRef.current = parsed
          ? { ...parsed, files: { ...parsed.files, ...persistedFiles } }
          : { elements: [], appState: {}, files: persistedFiles };
        setState({ status: "ready" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("WhiteboardEditorView.load", error);
        setState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [whiteboardId, whiteboardRepository]);

  // Refreshes the Whiteboards home screen's cached thumbnail from
  // whatever is currently on the canvas — `apiRef.current` stays the
  // last live API instance even after Excalidraw's own DOM starts
  // unmounting (refs aren't cleared by unmount), so this is safe to
  // call from an unmount cleanup too, not just a button handler.
  async function generateAndSaveThumbnail() {
    const api = apiRef.current;
    if (!whiteboardId || !api) return;
    try {
      const { renderWhiteboardThumbnail } = await import("../lib/whiteboard/whiteboardThumbnail");
      const dataUrl = await renderWhiteboardThumbnail(
        api.getSceneElements(),
        api.getAppState(),
        api.getFiles(),
      );
      if (dataUrl) {
        await whiteboardRepository.saveWhiteboardThumbnail(whiteboardId, dataUrl);
      }
    } catch (error) {
      logDevError("WhiteboardEditorView.thumbnail", error);
    }
  }

  useEffect(
    () => () => {
      void flush();
      // Best-effort fallback for exit paths other than the explicit
      // "Back to Whiteboards" button (which already awaits this before
      // navigating — see `handleBack` below): browser back/forward,
      // closing the window, etc. The home screen's own thumbnail is
      // simply not guaranteed fresh for those paths.
      void generateAndSaveThumbnail();
    },
    [flush],
  );

  async function handleBack() {
    await flush();
    await generateAndSaveThumbnail();
    navigate("/whiteboards");
  }

  async function handleToggleFavorite() {
    if (!whiteboard) return;
    const updated = await whiteboardRepository.setFavorite(whiteboard.id, !whiteboard.isFavorite);
    setWhiteboard(updated);
  }

  // Both handlers below dynamically `import()` Excalidraw-dependent
  // modules rather than importing them at the top of this file — this
  // file is itself eagerly imported by `AppRoutes.tsx` (unlike
  // `WhiteboardCanvas`, which is `React.lazy()`-loaded below), so a
  // top-level runtime import here would defeat the entire point of
  // lazy-loading Excalidraw: it would be parsed on every NexaNote
  // startup again. See docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading".
  async function handleExport(format: "excalidraw" | "png" | "svg") {
    const api = apiRef.current;
    if (!api) return;
    setExportError(null);
    try {
      const { exportWhiteboardAsExcalidrawFile, exportWhiteboardAsPng, exportWhiteboardAsSvg } =
        await import("../lib/whiteboard/whiteboardExportImport");
      const elements = api.getSceneElements();
      const appState = api.getAppState();
      const files = api.getFiles();
      const title = whiteboard?.title ?? "whiteboard";
      if (format === "excalidraw") {
        exportWhiteboardAsExcalidrawFile(elements, appState, files, title);
      } else if (format === "png") {
        await exportWhiteboardAsPng(elements, appState, files, title);
      } else {
        await exportWhiteboardAsSvg(elements, appState, files, title);
      }
    } catch (error) {
      logDevError("WhiteboardEditorView.export", error);
      setExportError(toUserMessage(error));
    }
  }

  async function handleImportFile(file: File) {
    setImportError(null);
    const [{ importWhiteboardFile }, { CaptureUpdateAction }] = await Promise.all([
      import("../lib/whiteboard/whiteboardExportImport"),
      import("@excalidraw/excalidraw"),
    ]);
    const result = await importWhiteboardFile(file);
    if (result.status === "too_large") {
      setImportError("This file is too large to import.");
      return;
    }
    if (result.status === "invalid") {
      setImportError("This file isn't a valid whiteboard export.");
      return;
    }
    const api = apiRef.current;
    if (!api) return;
    if (Object.keys(result.scene.files).length > 0) {
      api.addFiles(Object.values(result.scene.files));
    }
    api.updateScene({
      elements: result.scene.elements,
      // `restoreAppState` (inside `loadFromBlob`) already normalizes every
      // field to a concrete value, but its return type is `Partial<AppState>`
      // while `updateScene`'s generic wants a `Pick<AppState, K>` for some
      // specific `K` — there's no meaningful narrower `K` to give here since
      // an imported file can restore any subset of app state fields.
      appState: result.scene.appState as Parameters<typeof api.updateScene>[0]["appState"],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  async function handleOpenSaveAsTemplate() {
    const api = apiRef.current;
    if (!api) return;
    const { serializeAsJSON } = await import("@excalidraw/excalidraw");
    const sceneJson = serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "database");
    setSaveTemplateSceneJson(sceneJson);
    setTemplateError(null);
    setSaveTemplateOpen(true);
  }

  async function handleSaveAsTemplate(submission: SaveAsTemplateSubmission) {
    if (!whiteboardId) return;
    setIsSavingTemplate(true);
    setTemplateError(null);
    try {
      let sceneJson = saveTemplateSceneJson;
      if (!submission.keepPageLinks) sceneJson = stripPageLinks(sceneJson);
      if (!submission.keepLocalImages) sceneJson = stripLocalImages(sceneJson);
      await whiteboardRepository.saveWhiteboardAsTemplate({
        title: submission.title,
        description: submission.description.length > 0 ? submission.description : null,
        category: submission.category,
        sceneJson,
        duplicateFilesFrom: submission.keepLocalImages ? whiteboardId : null,
      });
      setSaveTemplateOpen(false);
    } catch (error) {
      logDevError("WhiteboardEditorView.saveAsTemplate", error);
      setTemplateError(toUserMessage(error));
    } finally {
      setIsSavingTemplate(false);
    }
  }

  function handleOpenLinkPicker() {
    const api = apiRef.current;
    if (!api) return;
    const selectedIds = Object.keys(selectedElementIdsRef.current);
    if (selectedIds.length === 0) {
      setLinkError("Select an element first, then choose Link to page.");
      return;
    }
    setLinkError(null);
    setLinkPickerOpen(true);
  }

  async function handleSelectPageForLink(page: Page) {
    setLinkPickerOpen(false);
    const api = apiRef.current;
    if (!api) return;
    const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
    const selectedIds = selectedElementIdsRef.current;
    const uri = makePageLink(page.id);
    const updatedElements = api.getSceneElements().map((element) =>
      selectedIds[element.id] ? { ...element, link: uri } : element,
    );
    api.updateScene({
      elements: updatedElements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  async function handlePageLinkOpen(pageId: string) {
    await flush();
    navigate(`/page/${pageId}`);
  }

  function handleFilesChange(files: BinaryFiles) {
    if (!whiteboardId) return;
    for (const [fileId, file] of Object.entries(files)) {
      if (knownFileIdsRef.current.has(fileId)) continue;
      knownFileIdsRef.current.add(fileId);
      persistWhiteboardImageFile(whiteboardId, fileId, file.dataURL, whiteboardRepository).catch(
        (error: unknown) => {
          // A failed local-image persist should never block drawing or
          // scene autosave — the element itself is still saved (just
          // without this backing file surviving a reload). Not
          // surfaced as a blocking error for the same reason.
          knownFileIdsRef.current.delete(fileId);
          logDevError("WhiteboardEditorView.persistImage", error);
        },
      );
    }
  }

  const saveStatusLabel = useMemo(() => {
    switch (saveStatus) {
      case "saving":
        return "Saving…";
      case "saved":
        return "Saved";
      case "error":
        return "Couldn't save";
      default:
        return "";
    }
  }, [saveStatus]);

  if (state.status === "error") {
    return (
      <div className="flex h-full flex-col p-8">
        <ErrorState message={state.message} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton label="Back to Whiteboards" onClick={() => void handleBack()}>
            <ArrowLeft aria-hidden="true" size={16} />
          </IconButton>
          <span className="truncate text-sm font-medium text-foreground">
            {whiteboard?.title ?? "Loading…"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {saveStatusLabel}
          </span>
          <input
            ref={importInputRef}
            type="file"
            accept=".excalidraw,.json,application/json"
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleImportFile(file);
            }}
          />
          <IconButton label="Import whiteboard file" onClick={() => importInputRef.current?.click()}>
            <Upload aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Export as .excalidraw" onClick={() => void handleExport("excalidraw")}>
            <FileJson aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Export as PNG" onClick={() => void handleExport("png")}>
            <ImageIcon aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Export as SVG" onClick={() => void handleExport("svg")}>
            <Download aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Link selection to page" onClick={handleOpenLinkPicker}>
            <Link2 aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Save as template" onClick={() => void handleOpenSaveAsTemplate()}>
            <BookmarkPlus aria-hidden="true" size={16} />
          </IconButton>
          {whiteboard && (
            <IconButton
              label={whiteboard.isFavorite ? "Remove from favorites" : "Add to favorites"}
              onClick={() => void handleToggleFavorite()}
            >
              <Star
                aria-hidden="true"
                size={16}
                className={whiteboard.isFavorite ? "fill-current text-amber-500" : ""}
              />
            </IconButton>
          )}
        </div>
      </div>
      {(exportError || importError || linkError || templateError) && (
        <p role="alert" className="border-b border-border px-3 py-1.5 text-xs text-destructive">
          {exportError ?? importError ?? linkError ?? templateError}
        </p>
      )}
      <SaveAsTemplateDialog
        open={saveTemplateOpen}
        sourceTitle={whiteboard?.title ?? ""}
        sceneJson={saveTemplateSceneJson}
        isSaving={isSavingTemplate}
        onCancel={() => setSaveTemplateOpen(false)}
        onSave={(submission) => void handleSaveAsTemplate(submission)}
      />
      <div className="min-h-0 flex-1">
        {state.status === "ready" && (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2 className="nn-spin" size={20} aria-hidden="true" />
              </div>
            }
          >
            <WhiteboardCanvas
              initialData={initialDataRef.current}
              onSceneChange={notifyChange}
              onSelectionChange={(selectedElementIds) => {
                selectedElementIdsRef.current = selectedElementIds;
              }}
              onFilesChange={handleFilesChange}
              onApiReady={(api) => {
                apiRef.current = api;
              }}
              onPageLinkOpen={(pageId) => void handlePageLinkOpen(pageId)}
              theme={resolvedTheme}
            />
          </Suspense>
        )}
      </div>
      <PageLinkPickerDialog
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onSelect={(page) => void handleSelectPageForLink(page)}
      />
    </div>
  );
}
