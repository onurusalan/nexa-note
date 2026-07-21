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
  Palette,
  Star,
  Upload,
  GitBranch,
  LayoutGrid,
  Shapes,
  Spline,
  SlidersHorizontal,
  Presentation as PresentationIcon,
} from "lucide-react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { useWhiteboardAutosave } from "../hooks/useWhiteboardAutosave";
import { useUserTemplates } from "../hooks/useUserTemplates";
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
import { WhiteboardCustomizationPanel } from "../components/whiteboard/WhiteboardCustomizationPanel";
import { WhiteboardLayoutPanel, type LayoutAction } from "../components/whiteboard/WhiteboardLayoutPanel";
import { WhiteboardComponentBrowser } from "../components/whiteboard/WhiteboardComponentBrowser";
import { WhiteboardConnectorPanel } from "../components/whiteboard/WhiteboardConnectorPanel";
import { WhiteboardOnboarding } from "../components/whiteboard/WhiteboardOnboarding";
import { WhiteboardShortcutsDialog } from "../components/whiteboard/WhiteboardShortcutsDialog";
import { WhiteboardExportDialog } from "../components/whiteboard/WhiteboardExportDialog";
import type { ExportOptions, ExportResult } from "../lib/whiteboard/whiteboardExport";
import { PresentationSetupPanel, type StartPresentationRequest } from "../components/whiteboard/PresentationSetupPanel";
import { WhiteboardPresentation } from "../components/whiteboard/WhiteboardPresentation";
import type { PresentationPlan } from "../lib/whiteboard/presentationPlan";
import type { PresentationTransitionMode } from "../lib/whiteboard/presentationPreferences";
import { TemplatePickerDialog } from "../components/whiteboard/TemplatePickerDialog";
import type { WhiteboardTemplate } from "../lib/whiteboard/templates";
import { makePageLink } from "../lib/whiteboard/pageLink";
import { loadWhiteboardFiles, persistWhiteboardImageFile } from "../lib/whiteboard/whiteboardImages";
import { stripLocalImages, stripPageLinks } from "../lib/whiteboard/templatePrivacyScan";
import { isTemplateElement } from "../lib/whiteboard/templateMetadata";
import { applyCustomization, resetTemplateStyling, type CustomizationScope } from "../lib/whiteboard/applyCustomization";
import { getStylePreset, type StylePresetId } from "../lib/whiteboard/customizationPresets";
import * as layoutTools from "../lib/whiteboard/layoutTools";
import { computeComponentInsertPosition, type WhiteboardComponentDefinition } from "../lib/whiteboard/whiteboardComponents";
import { getRecentComponentIds, recordRecentComponentId } from "../lib/whiteboard/recentComponents";
import { applyConnectorPreset, reverseConnectorDirection } from "../lib/whiteboard/connectorEditing";
import { setConnectorLabel, removeConnectorLabel } from "../lib/whiteboard/connectorLabels";
import { WhiteboardDecisionBranchPanel } from "../components/whiteboard/WhiteboardDecisionBranchPanel";
import {
  createDecisionBranch,
  defaultLabelText,
  defaultTargetText,
  detectOrientation,
  isDecisionNode,
  type BranchKind,
} from "../lib/whiteboard/decisionBranches";
import {
  createCard,
  createProcessStep,
  createSticky,
  createText,
  estimateTextSize,
  type TemplateElementInput,
} from "../lib/whiteboard/templateComponents";
import { COLOR_FAMILIES, TYPOGRAPHY, type ConnectorPresetKey } from "../lib/whiteboard/designTokens";
import { isMeaningfullyBlankWhiteboard, type BlankCheckElement } from "../lib/whiteboard/blankWhiteboard";
import { dismissOnboardingForWhiteboard, isOnboardingDismissed } from "../lib/whiteboard/onboardingDismissal";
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
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  // A single stable snapshot taken the moment the export dialog opens
  // — the dialog computes its live dimension estimate and performs the
  // real export from this, never by re-reading the live Excalidraw API
  // again mid-session, so a concurrent edit can't produce an
  // inconsistent result and changing an option never re-serializes the
  // scene. See docs/WHITEBOARD_EXPORT.md "Performance".
  const exportSnapshotRef = useRef<{
    elements: ReturnType<ExcalidrawImperativeAPI["getSceneElements"]>;
    appState: ReturnType<ExcalidrawImperativeAPI["getAppState"]>;
    files: ReturnType<ExcalidrawImperativeAPI["getFiles"]>;
    selectedElementIds: Readonly<Record<string, boolean>>;
  } | null>(null);
  // Phase 12 — presentation mode. A single stable snapshot taken the
  // moment the setup panel opens, exactly like `exportSnapshotRef`
  // above — the setup panel and the live session below never re-read
  // the Excalidraw API themselves.
  const presentationSnapshotRef = useRef<{
    elements: ReturnType<ExcalidrawImperativeAPI["getSceneElements"]>;
    appState: ReturnType<ExcalidrawImperativeAPI["getAppState"]>;
    files: ReturnType<ExcalidrawImperativeAPI["getFiles"]>;
  } | null>(null);
  const [presentationSetupOpen, setPresentationSetupOpen] = useState(false);
  const [activePresentation, setActivePresentation] = useState<{
    plan: PresentationPlan;
    startSlideKey: string;
    transitionMode: PresentationTransitionMode;
  } | null>(null);
  // The wrapper around both the canvas and the presentation overlay —
  // fullscreen is requested on this (never the overlay alone), and
  // `viewModeEnabled` below is the single source of truth Excalidraw's
  // own real read-only mode is driven from, restored to its prior
  // value (always `false` today — no other NexaNote feature sets it
  // yet) the instant presentation ends.
  const presentationContainerRef = useRef<HTMLDivElement | null>(null);
  const wasViewModeEnabledBeforePresentationRef = useRef(false);
  const preferredStartFrameIdRef = useRef<string | null>(null);
  const originalSelectedElementIdsRef = useRef<Readonly<Record<string, boolean>>>({});
  const pendingSelectionRestoreRef = useRef<Readonly<Record<string, boolean>> | null>(null);

  const [importError, setImportError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [saveTemplateSceneJson, setSaveTemplateSceneJson] = useState(EMPTY_SCENE_JSON);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [customizePanelOpen, setCustomizePanelOpen] = useState(false);
  const [taggedElementCount, setTaggedElementCount] = useState(0);
  const [taggedSelectedCount, setTaggedSelectedCount] = useState(0);
  const [layoutPanelOpen, setLayoutPanelOpen] = useState(false);
  const [layoutSelectedCount, setLayoutSelectedCount] = useState(0);
  const [diagramLimitation, setDiagramLimitation] = useState<string | null>(null);
  const [componentBrowserOpen, setComponentBrowserOpen] = useState(false);
  const [recentComponentIds, setRecentComponentIds] = useState<string[]>([]);
  const componentInsertCountRef = useRef(0);
  const [connectorPanelOpen, setConnectorPanelOpen] = useState(false);
  const [selectedArrowCount, setSelectedArrowCount] = useState(0);
  const [reversibleArrowId, setReversibleArrowId] = useState<string | null>(null);
  const [currentLabelText, setCurrentLabelText] = useState<string | null>(null);
  const [decisionBranchPanelOpen, setDecisionBranchPanelOpen] = useState(false);
  const [selectedDecisionNodeId, setSelectedDecisionNodeId] = useState<string | null>(null);
  const branchInsertCountRef = useRef(0);
  // Phase 10 — blank-whiteboard onboarding. `isBlank` starts `true`
  // but is never shown until `state.status === "ready"` (below), so
  // there is no flash on a whiteboard that turns out to have content.
  const [isBlank, setIsBlank] = useState(true);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [onboardingTemplatePickerOpen, setOnboardingTemplatePickerOpen] = useState(false);
  const [onboardingLinkPickerOpen, setOnboardingLinkPickerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // A separate, monotonic counter from `componentInsertCountRef` — the
  // same deterministic diagonal-offset collision policy
  // (`computeComponentInsertPosition`) as component insertion, but
  // onboarding actions shouldn't perturb (or be perturbed by) the
  // component browser's own insertion cadence.
  const onboardingInsertCountRef = useRef(0);
  const userTemplatesResult = useUserTemplates();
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
        setIsBlank(
          isMeaningfullyBlankWhiteboard(
            (initialDataRef.current.elements ?? []) as unknown as BlankCheckElement[],
          ),
        );
        setOnboardingDismissed(isOnboardingDismissed(whiteboardId));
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

  /**
   * Opens the Phase 11 professional export dialog against a single,
   * frozen snapshot of the live scene — the dialog itself never
   * touches `apiRef` again, so browsing options can't drift from what
   * the dimension estimate shows, and export always renders exactly
   * what was live at the moment the dialog opened.
   */
  function handleOpenExportDialog() {
    const api = apiRef.current;
    if (!api) return;
    exportSnapshotRef.current = {
      elements: api.getSceneElements(),
      appState: api.getAppState(),
      files: api.getFiles(),
      selectedElementIds: selectedElementIdsRef.current,
    };
    setExportError(null);
    setExportDialogOpen(true);
  }

  async function handleAdvancedExport(options: ExportOptions): Promise<ExportResult> {
    const snapshot = exportSnapshotRef.current;
    if (!snapshot) return { status: "error", message: "Nothing to export." };
    try {
      const { performWhiteboardExport } = await import("../lib/whiteboard/whiteboardExport");
      return await performWhiteboardExport(
        snapshot.elements,
        snapshot.appState,
        snapshot.files,
        whiteboard?.title ?? "whiteboard",
        options,
        snapshot.selectedElementIds,
      );
    } catch (error) {
      logDevError("WhiteboardEditorView.advancedExport", error);
      return { status: "error", message: toUserMessage(error) };
    }
  }

  /**
   * Phase 12 — opens the presentation setup panel against a fresh
   * snapshot of the live scene, exactly like `handleOpenExportDialog`
   * above. Guarded by the toolbar button's own `disabled={isBlank}` —
   * this never opens for a genuinely empty board (see
   * `isMeaningfullyBlankWhiteboard`, the same predicate the onboarding
   * surface already relies on).
   */
  function handleOpenPresentationSetup() {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    presentationSnapshotRef.current = {
      elements,
      appState: api.getAppState(),
      files: api.getFiles(),
    };
    // Captured from the reactively-tracked ref (never a fresh
    // `api.getAppState()` read here) for the same reason
    // `WhiteboardCanvas`'s `onSelectionChange` doc comment already
    // explains: this very click (on a DOM button outside the canvas)
    // can itself clear Excalidraw's live selection before a later,
    // fresh API read would see it. This is the selection presentation
    // restores on exit — see `originalSelectedElementIdsRef` below.
    originalSelectedElementIdsRef.current = selectedElementIdsRef.current;
    // Exactly one frame selected on canvas → preselected as the setup
    // panel's start slide; anything else (none, or multiple) has no
    // single unambiguous preference.
    const selectedIds = Object.keys(selectedElementIdsRef.current).filter((id) => selectedElementIdsRef.current[id]);
    const singleSelected = selectedIds.length === 1 ? elements.find((el) => el.id === selectedIds[0]) : undefined;
    preferredStartFrameIdRef.current = singleSelected && singleSelected.type === "frame" ? singleSelected.id : null;
    setPresentationSetupOpen(true);
  }

  /**
   * Re-reads the canonical scene fresh right before actually starting
   * (per docs/WHITEBOARD_PRESENTATION_MODE.md "Stale plan safety" —
   * the setup panel's own plan could otherwise go stale if scene
   * content changed while it was open), enables Excalidraw's own real
   * view mode on the very same editor instance, and mounts the live
   * session. Never creates a second editor, never touches scene
   * elements, never autosaves.
   */
  function handleStartPresentation(request: StartPresentationRequest) {
    const api = apiRef.current;
    if (!api) return;
    wasViewModeEnabledBeforePresentationRef.current = api.getAppState().viewModeEnabled;
    presentationSnapshotRef.current = {
      elements: api.getSceneElements(),
      appState: api.getAppState(),
      files: api.getFiles(),
    };
    setPresentationSetupOpen(false);
    setActivePresentation(request);
  }

  /**
   * `WhiteboardPresentation` already restores scroll/zoom/tool itself
   * before calling this — `selectionToRestore` is handled separately,
   * one render later (see the `useEffect` below), because Excalidraw's
   * own view mode silently ignores a populated `selectedElementIds`
   * while `viewModeEnabled` is still `true`, and it only flips back to
   * `false` once *this* state update actually re-renders.
   */
  function handleExitPresentation(selectionToRestore: Readonly<Record<string, boolean>>) {
    pendingSelectionRestoreRef.current = selectionToRestore;
    setActivePresentation(null);
  }

  // Runs after the render where `viewModeEnabled` has already gone
  // back to `false` — React flushes a child's effects (here,
  // `WhiteboardCanvas`/`Excalidraw` reacting to the prop change)
  // before the parent's on the same commit, so by the time this runs,
  // Excalidraw is genuinely out of view mode and ready to accept a
  // real selection again.
  useEffect(() => {
    if (activePresentation) return;
    const pending = pendingSelectionRestoreRef.current;
    if (!pending) return;
    pendingSelectionRestoreRef.current = null;
    const api = apiRef.current;
    if (!api) return;
    void import("@excalidraw/excalidraw").then(({ CaptureUpdateAction }) => {
      api.updateScene({ appState: { selectedElementIds: pending as never }, captureUpdate: CaptureUpdateAction.NEVER });
    });
  }, [activePresentation]);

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
      const newTemplate = await whiteboardRepository.saveWhiteboardAsTemplate({
        title: submission.title,
        description: submission.description.length > 0 ? submission.description : null,
        category: submission.category,
        sceneJson,
        duplicateFilesFrom: submission.keepLocalImages ? whiteboardId : null,
      });
      setSaveTemplateOpen(false);
      // Real thumbnail generation for the new template — rendered
      // from the exact `sceneJson` actually stored (after any
      // page-link/local-image stripping), not the live canvas, so the
      // gallery never shows a thumbnail with content the saved
      // template doesn't actually have. Best-effort: a failure here
      // must never surface as a "save as template" error — the
      // gallery's own lazy client-side rendering already covers a
      // template with no stored thumbnail.
      void (async () => {
        try {
          const { renderSceneThumbnailFromJson } = await import("../lib/whiteboard/sceneThumbnail");
          const dataUrl = await renderSceneThumbnailFromJson(sceneJson);
          if (dataUrl) await whiteboardRepository.saveWhiteboardThumbnail(newTemplate.id, dataUrl);
        } catch (error) {
          logDevError("WhiteboardEditorView.saveAsTemplateThumbnail", error);
        }
      })();
    } catch (error) {
      logDevError("WhiteboardEditorView.saveAsTemplate", error);
      setTemplateError(toUserMessage(error));
    } finally {
      setIsSavingTemplate(false);
    }
  }

  function handleOpenCustomizePanel() {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    const selectedIds = selectedElementIdsRef.current;
    setTaggedElementCount(elements.filter((el) => isTemplateElement(el)).length);
    setTaggedSelectedCount(elements.filter((el) => selectedIds[el.id] && isTemplateElement(el)).length);
    setCustomizePanelOpen(true);
  }

  /**
   * Shared by customization (Apply/Reset), layout tools, and connector
   * editing/labels: reads the live scene fresh (so an action always
   * acts on exactly what's on screen, never a stale snapshot),
   * computes the new elements/background via the given pure transform,
   * and commits the whole result through one `updateScene` call — a
   * single history entry, so it's one real undo step regardless of how
   * many elements changed. Never autosaves directly; the existing
   * `onChange` → `notifyChange` debounce path (already wired to
   * `WhiteboardCanvas`) picks this up exactly like any other edit.
   */
  async function commitSceneTransform(
    transform: (elements: readonly unknown[], selectedIds: Readonly<Record<string, boolean>>) => {
      elements: unknown[];
      viewBackgroundColor: string | null;
    },
  ) {
    const api = apiRef.current;
    if (!api) return;
    const originalElements = api.getSceneElements();
    const originalById = new Map(originalElements.map((el) => [el.id, el]));
    const { elements, viewBackgroundColor } = transform(originalElements, selectedElementIdsRef.current);
    const { CaptureUpdateAction, bumpVersion, restoreElements } = await import("@excalidraw/excalidraw");

    // Pure transforms (`applyCustomization`/`layoutTools`/
    // `connectorEditing`/`connectorLabels`) return plain spread copies
    // for changed elements — they deliberately stay
    // Excalidraw-independent (see applyCustomization.ts) so they never
    // touch `version`/`versionNonce`/`updated`. Two distinct gaps that
    // must each be closed, not just one:
    //
    // 1. An EXISTING element that changed needs `bumpVersion()` — an
    //    unbumped copy is indistinguishable from the original as far
    //    as Excalidraw's undo-history diffing is concerned, so the
    //    edit applies visually but leaves nothing real for Cmd+Z to
    //    revert to (the Phase 5 customization bug).
    // 2. A BRAND-NEW element (e.g. a freshly added connector label —
    //    Phase 8.2) has no prior `version` to bump *from* at all:
    //    `bumpVersion` only increments an existing numeric version, so
    //    calling it on an element that never had one produces
    //    `NaN` — which Excalidraw's own reconciliation then silently
    //    rejects on every later update (a `NaN` "current version"
    //    fails every version-comparison check), leaving the element
    //    permanently stuck in whatever broken state it was created
    //    with. New elements need `restoreElements()` normalization
    //    (the same one `whiteboardComponents.ts`'s component insertion
    //    already uses), not `bumpVersion`.
    const brandNewElements: unknown[] = [];
    const versionedElements = elements.map((element) => {
      const id = (element as { id: string }).id;
      const original = originalById.get(id);
      if (element === original) return element;
      if (!original) {
        brandNewElements.push(element);
        return element;
      }
      return bumpVersion(element as Parameters<typeof bumpVersion>[0]);
    });

    let finalElements = versionedElements;
    if (brandNewElements.length > 0) {
      const restoredNew = restoreElements(brandNewElements as Parameters<typeof restoreElements>[0], null);
      const restoredById = new Map(restoredNew.map((el) => [el.id, el]));
      finalElements = versionedElements.map((element) => restoredById.get((element as { id: string }).id) ?? element);
    }

    api.updateScene({
      elements: finalElements as Parameters<typeof api.updateScene>[0]["elements"],
      appState: viewBackgroundColor ? { viewBackgroundColor } : undefined,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  function handleApplyCustomization(presetId: StylePresetId, scope: CustomizationScope) {
    const preset = getStylePreset(presetId);
    if (!preset) return;
    void commitSceneTransform((elements, selectedIds) => {
      const result = applyCustomization({
        elements: elements as never,
        preset,
        scope,
        selectedIds: new Set(Object.keys(selectedIds).filter((id) => selectedIds[id])),
      });
      return result;
    });
  }

  function handleResetCustomization(scope: CustomizationScope) {
    void commitSceneTransform((elements, selectedIds) => {
      const result = resetTemplateStyling(
        elements as never,
        scope,
        new Set(Object.keys(selectedIds).filter((id) => selectedIds[id])),
      );
      return result;
    });
  }

  function handleOpenLayoutPanel() {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    const selectedIds = selectedElementIdsRef.current;
    const eligibleSelected = elements.filter(
      (el) => selectedIds[el.id] && !("locked" in el && el.locked) && el.type !== "arrow" && el.type !== "line",
    );
    setLayoutSelectedCount(eligibleSelected.length);
    setDiagramLimitation(null);
    setLayoutPanelOpen(true);
  }

  function handleLayoutAction(action: LayoutAction) {
    void commitSceneTransform((elements, selectedIds) => {
      const ids = new Set(Object.keys(selectedIds).filter((id) => selectedIds[id]));
      const layoutFn = {
        "align-left": layoutTools.alignLeft,
        "align-right": layoutTools.alignRight,
        "align-h-center": layoutTools.alignHorizontalCenters,
        "align-top": layoutTools.alignTop,
        "align-bottom": layoutTools.alignBottom,
        "align-v-center": layoutTools.alignVerticalCenters,
        "distribute-horizontal": layoutTools.distributeHorizontally,
        "distribute-vertical": layoutTools.distributeVertically,
        "match-width": layoutTools.matchWidth,
        "match-height": layoutTools.matchHeight,
        "stack-horizontal": layoutTools.stackHorizontally,
        "stack-vertical": layoutTools.stackVertically,
        tidy: layoutTools.tidySelection,
      }[action];
      const nextElements = layoutFn(elements as never, ids);
      return { elements: nextElements, viewBackgroundColor: null };
    });
  }

  function handleArrangeGrid(columns: number) {
    void commitSceneTransform((elements, selectedIds) => {
      const ids = new Set(Object.keys(selectedIds).filter((id) => selectedIds[id]));
      const nextElements = layoutTools.arrangeGrid(elements as never, ids, columns);
      return { elements: nextElements, viewBackgroundColor: null };
    });
  }

  function handleDiagramLayout(direction: layoutTools.DiagramDirection) {
    const api = apiRef.current;
    if (!api) return;
    const ids = new Set(
      Object.keys(selectedElementIdsRef.current).filter((id) => selectedElementIdsRef.current[id]),
    );
    const result = layoutTools.layoutDiagram(api.getSceneElements() as never, ids, direction);
    if (!result.applied) {
      // No scene mutation at all when the selection isn't eligible —
      // committing an unchanged scene through `updateScene` would still
      // push a no-op entry onto Excalidraw's undo stack.
      setDiagramLimitation(result.limitation ?? null);
      return;
    }
    setDiagramLimitation(null);
    void commitSceneTransform(() => ({ elements: result.elements, viewBackgroundColor: null }));
  }

  function handleOpenConnectorPanel() {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    const selectedIds = selectedElementIdsRef.current;
    const selectedArrows = elements.filter((el) => selectedIds[el.id] && el.type === "arrow");
    setSelectedArrowCount(selectedArrows.length);
    const singleArrowId = selectedArrows.length === 1 ? selectedArrows[0].id : null;
    setReversibleArrowId(singleArrowId);
    if (singleArrowId) {
      const label = elements.find(
        (el) => el.type === "text" && (el as { containerId?: string }).containerId === singleArrowId && !el.isDeleted,
      );
      setCurrentLabelText((label as { text?: string } | undefined)?.text ?? null);
    } else {
      setCurrentLabelText(null);
    }
    setConnectorPanelOpen(true);
  }

  function handleApplyConnectorPreset(presetId: ConnectorPresetKey) {
    void commitSceneTransform((elements, selectedIds) => {
      const ids = new Set(Object.keys(selectedIds).filter((id) => selectedIds[id]));
      const result = applyConnectorPreset(elements as never, presetId, ids);
      return { elements: result.elements, viewBackgroundColor: null };
    });
  }

  function handleReverseConnector() {
    if (!reversibleArrowId) return;
    const arrowId = reversibleArrowId;
    void commitSceneTransform((elements) => {
      const result = reverseConnectorDirection(elements as never, arrowId);
      return { elements: result.elements, viewBackgroundColor: null };
    });
  }

  function handleSetConnectorLabel(text: string) {
    if (!reversibleArrowId || text.trim().length === 0) return;
    const arrowId = reversibleArrowId;
    void commitSceneTransform((elements) => {
      const result = setConnectorLabel(elements as never, arrowId, text);
      return { elements: result.elements, viewBackgroundColor: null };
    });
    setCurrentLabelText(text);
  }

  function handleRemoveConnectorLabel() {
    if (!reversibleArrowId) return;
    const arrowId = reversibleArrowId;
    void commitSceneTransform((elements) => {
      const result = removeConnectorLabel(elements as never, arrowId);
      return { elements: result.elements, viewBackgroundColor: null };
    });
    setCurrentLabelText(null);
  }

  function handleOpenDecisionBranchPanel() {
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    const selectedIds = Object.keys(selectedElementIdsRef.current).filter((id) => selectedElementIdsRef.current[id]);
    const single = selectedIds.length === 1 ? elements.find((el) => el.id === selectedIds[0]) : undefined;
    const compatible = single && !("locked" in single && single.locked) && isDecisionNode(single as never);
    setSelectedDecisionNodeId(compatible ? single!.id : null);
    setDecisionBranchPanelOpen(true);
  }

  function commitDecisionBranches(kinds: BranchKind[], customLabelText?: string) {
    const decisionNodeId = selectedDecisionNodeId;
    if (!decisionNodeId) return;
    void commitSceneTransform((elements) => {
      const orientation = detectOrientation(elements as never, decisionNodeId);
      let current = elements as never as ReturnType<typeof createDecisionBranch>["elements"];
      let anyChanged = false;
      kinds.forEach((kind, index) => {
        const lane = index === 0 ? "primary" : "secondary";
        const labelText = kind === "custom" ? (customLabelText ?? "") : defaultLabelText(kind);
        const targetText = kind === "custom" ? (customLabelText ?? "New step") : defaultTargetText(kind);
        branchInsertCountRef.current += 1;
        const result = createDecisionBranch({
          elements: current,
          decisionNodeId,
          kind,
          labelText,
          lane,
          orientation,
          idPrefix: `branch-${decisionNodeId}-${branchInsertCountRef.current}`,
          targetText,
        });
        if (result.error) return;
        current = result.elements;
        anyChanged = true;
      });
      return { elements: anyChanged ? current : (elements as unknown[]), viewBackgroundColor: null };
    });
  }

  function handleAddYesBranch() {
    commitDecisionBranches(["yes"]);
  }

  function handleAddNoBranch() {
    commitDecisionBranches(["no"]);
  }

  function handleAddBothBranches() {
    commitDecisionBranches(["yes", "no"]);
  }

  function handleAddCustomBranch(labelText: string) {
    commitDecisionBranches(["custom"], labelText);
  }

  function handleOpenComponentBrowser() {
    setRecentComponentIds(getRecentComponentIds());
    setComponentBrowserOpen(true);
  }

  /**
   * Inserts a real, editable component group at the current viewport
   * center — computed from Excalidraw's own `viewportCoordsToSceneCoords`
   * against the live `AppState`, never a fixed document coordinate (a
   * fixed `0,0` would land the component off-screen for any board the
   * user has panned or zoomed away from its origin). New elements are
   * run through Excalidraw's own `restoreElements()` before being
   * merged into the scene — the same normalization
   * (`version`/`versionNonce`/`seed`/etc.) that loading a whiteboard or
   * template already relies on, since these are freshly built plain
   * objects that never went through Excalidraw's own creation path.
   */
  async function handleInsertComponent(definition: WhiteboardComponentDefinition) {
    const api = apiRef.current;
    if (!api) return;
    const { restoreElements, CaptureUpdateAction, viewportCoordsToSceneCoords } = await import("@excalidraw/excalidraw");
    const appState = api.getAppState();
    const center = viewportCoordsToSceneCoords(
      { clientX: appState.offsetLeft + appState.width / 2, clientY: appState.offsetTop + appState.height / 2 },
      appState,
    );
    const { x, y } = computeComponentInsertPosition(
      definition.defaultWidth,
      definition.defaultHeight,
      center.x,
      center.y,
      componentInsertCountRef.current,
    );
    componentInsertCountRef.current += 1;
    const idPrefix = crypto.randomUUID();
    const newElements = restoreElements(
      definition.build(idPrefix, x, y) as unknown as Parameters<typeof restoreElements>[0],
      null,
    );
    api.updateScene({
      elements: [...api.getSceneElements(), ...newElements] as Parameters<typeof api.updateScene>[0]["elements"],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    setRecentComponentIds(recordRecentComponentId(definition.id));
  }

  /**
   * Phase 10 — the shared insertion path every blank-whiteboard
   * onboarding starter action uses: viewport-aware placement (the
   * exact same `viewportCoordsToSceneCoords` + `computeComponentInsertPosition`
   * pattern `handleInsertComponent` above already established, so a
   * race where content appears between opening the whiteboard and
   * clicking a starter action still gets a collision-safe, cycling
   * diagonal offset rather than landing on top of existing content),
   * `restoreElements()` normalization, and one `updateScene` commit —
   * one undo step regardless of how many elements `build` returns.
   * `postProcess` (used only by "Add page link", to attach a `.link`
   * to the freshly-restored card) runs after normalization but still
   * inside the same single commit.
   */
  async function insertOnboardingElements(
    width: number,
    height: number,
    build: (idPrefix: string, x: number, y: number) => TemplateElementInput[],
    postProcess?: (elements: TemplateElementInput[], idPrefix: string) => TemplateElementInput[],
  ) {
    const api = apiRef.current;
    if (!api) return;
    const { restoreElements, CaptureUpdateAction, viewportCoordsToSceneCoords } = await import("@excalidraw/excalidraw");
    const appState = api.getAppState();
    const center = viewportCoordsToSceneCoords(
      { clientX: appState.offsetLeft + appState.width / 2, clientY: appState.offsetTop + appState.height / 2 },
      appState,
    );
    const { x, y } = computeComponentInsertPosition(width, height, center.x, center.y, onboardingInsertCountRef.current);
    onboardingInsertCountRef.current += 1;
    const idPrefix = crypto.randomUUID();
    let newElements = restoreElements(
      build(idPrefix, x, y) as unknown as Parameters<typeof restoreElements>[0],
      null,
    ) as unknown as TemplateElementInput[];
    if (postProcess) newElements = postProcess(newElements, idPrefix);
    const primaryId = newElements[0]?.id;
    api.updateScene({
      elements: [...api.getSceneElements(), ...newElements] as Parameters<typeof api.updateScene>[0]["elements"],
      appState: primaryId ? { selectedElementIds: { [primaryId]: true } } : undefined,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  function handleOnboardingAddSticky() {
    void insertOnboardingElements(200, 120, (idPrefix, x, y) => createSticky(idPrefix, x, y, "Write something…"));
  }

  function handleOnboardingAddText() {
    const { width, height } = estimateTextSize("Write something…", TYPOGRAPHY.body.fontSize);
    void insertOnboardingElements(width, height, (idPrefix, x, y) => [
      createText(idPrefix, x, y, "Write something…", "body", COLOR_FAMILIES.gray.primaryText),
    ]);
  }

  function handleOnboardingAddDiagramNode() {
    void insertOnboardingElements(200, 90, (idPrefix, x, y) =>
      createProcessStep({ id: idPrefix, x, y, width: 200, height: 90, stepNumber: 1, title: "Process" }),
    );
  }

  function handleOnboardingAddImage() {
    // Reuses Excalidraw's own built-in image tool (the same one the
    // toolbar/paste/drop flow already relies on — see
    // docs/WHITEBOARD_ONBOARDING.md) rather than a second file picker.
    // Selecting it triggers Excalidraw's native file dialog; a
    // cancelled dialog adds nothing, so the scene (and this
    // onboarding surface) stay exactly as they were.
    apiRef.current?.setActiveTool({ type: "image" });
  }

  function handleOnboardingOpenComponentLibrary() {
    handleOpenComponentBrowser();
  }

  function handleOnboardingViewShortcuts() {
    setShortcutsOpen(true);
  }

  function handleOnboardingStartFromTemplate() {
    setOnboardingTemplatePickerOpen(true);
  }

  /**
   * Applies a chosen template's scene directly onto the current
   * (blank) whiteboard, initializing it in place — rather than
   * creating a second, separate whiteboard row and navigating away
   * (which would strand this blank one). Parses via Excalidraw's own
   * `loadFromBlob` — the same defensive, validating parse
   * `sceneThumbnail.ts` and the `.excalidraw` import flow already use
   * — never a hand-rolled JSON reader. `TemplatePickerDialog` itself
   * already records Recently Used before calling this.
   */
  async function handleOnboardingUseTemplate(sceneJson: string) {
    const api = apiRef.current;
    if (!api) return;
    const { loadFromBlob, CaptureUpdateAction } = await import("@excalidraw/excalidraw");
    const blob = new Blob([sceneJson], { type: "application/json" });
    const restored = await loadFromBlob(blob, null, null);
    if (restored.files && Object.keys(restored.files).length > 0) {
      api.addFiles(Object.values(restored.files));
    }
    api.updateScene({
      elements: restored.elements,
      appState: restored.appState as Parameters<typeof api.updateScene>[0]["appState"],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    setOnboardingTemplatePickerOpen(false);
  }

  function handleOnboardingAddPageLink() {
    setOnboardingLinkPickerOpen(true);
  }

  /**
   * Unlike the toolbar's "Link selection to page" (which attaches a
   * link to an already-selected element), a blank board has nothing
   * to select yet — so this builds one small card (the same
   * `createCard` builder every template/component uses) showing the
   * page's real title, then sets its `.link` to the same
   * `nexanote://page/<uuid>` URI `makePageLink` produces everywhere
   * else, inside the same single commit `insertOnboardingElements`
   * already makes — never a second internal-link format.
   */
  async function handleSelectPageForOnboardingLink(page: Page) {
    setOnboardingLinkPickerOpen(false);
    const { bumpVersion } = await import("@excalidraw/excalidraw");
    const uri = makePageLink(page.id);
    await insertOnboardingElements(
      220,
      80,
      (idPrefix, x, y) =>
        createCard({ id: idPrefix, x, y, width: 220, height: 80, title: page.title, colorFamily: "blue" }),
      (elements, idPrefix) =>
        elements.map((element) =>
          element.id === idPrefix ? (bumpVersion({ ...element, link: uri } as never) as unknown as TemplateElementInput) : element,
        ),
    );
  }

  function handleDismissOnboarding() {
    if (!whiteboardId) return;
    dismissOnboardingForWhiteboard(whiteboardId);
    setOnboardingDismissed(true);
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
    const { CaptureUpdateAction, bumpVersion } = await import("@excalidraw/excalidraw");
    const selectedIds = selectedElementIdsRef.current;
    const uri = makePageLink(page.id);
    // See `commitSceneTransform`'s comment on why a plain spread copy
    // needs `bumpVersion` — otherwise this change applies visually but
    // leaves nothing real for Excalidraw's own undo history to revert.
    const updatedElements = api.getSceneElements().map((element) =>
      selectedIds[element.id] ? bumpVersion({ ...element, link: uri }) : element,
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
      {!activePresentation && (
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
          <IconButton label="Export options" onClick={handleOpenExportDialog}>
            <SlidersHorizontal aria-hidden="true" size={16} />
          </IconButton>
          <IconButton
            label={isBlank ? "Present whiteboard (add content first)" : "Present whiteboard"}
            disabled={isBlank}
            onClick={handleOpenPresentationSetup}
          >
            <PresentationIcon aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Link selection to page" onClick={handleOpenLinkPicker}>
            <Link2 aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Save as template" onClick={() => void handleOpenSaveAsTemplate()}>
            <BookmarkPlus aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Customize template" onClick={handleOpenCustomizePanel}>
            <Palette aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Layout tools" onClick={handleOpenLayoutPanel}>
            <LayoutGrid aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Components" onClick={handleOpenComponentBrowser}>
            <Shapes aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Connector style" onClick={handleOpenConnectorPanel}>
            <Spline aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Decision branch" onClick={handleOpenDecisionBranchPanel}>
            <GitBranch aria-hidden="true" size={16} />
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
      )}
      {!activePresentation && (exportError || importError || linkError || templateError) && (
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
      <WhiteboardCustomizationPanel
        open={customizePanelOpen}
        taggedElementCount={taggedElementCount}
        taggedSelectedCount={taggedSelectedCount}
        onClose={() => setCustomizePanelOpen(false)}
        onApply={handleApplyCustomization}
        onReset={handleResetCustomization}
      />
      <WhiteboardLayoutPanel
        open={layoutPanelOpen}
        selectedCount={layoutSelectedCount}
        onClose={() => setLayoutPanelOpen(false)}
        onAction={(action: LayoutAction) => handleLayoutAction(action)}
        onArrangeGrid={handleArrangeGrid}
        onDiagramLayout={handleDiagramLayout}
        diagramLimitation={diagramLimitation}
      />
      <WhiteboardComponentBrowser
        open={componentBrowserOpen}
        recentlyUsedIds={recentComponentIds}
        onClose={() => setComponentBrowserOpen(false)}
        onInsert={(definition) => void handleInsertComponent(definition)}
      />
      <WhiteboardConnectorPanel
        open={connectorPanelOpen}
        selectedArrowCount={selectedArrowCount}
        canReverse={reversibleArrowId !== null}
        currentLabelText={currentLabelText}
        onClose={() => setConnectorPanelOpen(false)}
        onApplyPreset={handleApplyConnectorPreset}
        onReverse={handleReverseConnector}
        onSetLabel={handleSetConnectorLabel}
        onRemoveLabel={handleRemoveConnectorLabel}
      />
      <WhiteboardDecisionBranchPanel
        open={decisionBranchPanelOpen}
        decisionNodeSelected={selectedDecisionNodeId !== null}
        onClose={() => setDecisionBranchPanelOpen(false)}
        onAddYes={handleAddYesBranch}
        onAddNo={handleAddNoBranch}
        onAddBoth={handleAddBothBranches}
        onAddCustom={handleAddCustomBranch}
      />
      {state.status === "ready" && isBlank && !onboardingDismissed && !activePresentation && (
        <WhiteboardOnboarding
          onStartFromTemplate={handleOnboardingStartFromTemplate}
          onAddSticky={handleOnboardingAddSticky}
          onAddText={handleOnboardingAddText}
          onAddDiagramNode={handleOnboardingAddDiagramNode}
          onAddImage={handleOnboardingAddImage}
          onAddPageLink={handleOnboardingAddPageLink}
          onOpenComponentLibrary={handleOnboardingOpenComponentLibrary}
          onViewShortcuts={handleOnboardingViewShortcuts}
          onDismiss={handleDismissOnboarding}
        />
      )}
      <div ref={presentationContainerRef} data-testid="whiteboard-canvas-area" className="relative min-h-0 flex-1">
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
              onElementsChange={(elements) => setIsBlank(isMeaningfullyBlankWhiteboard(elements))}
              onSelectionChange={(selectedElementIds) => {
                selectedElementIdsRef.current = selectedElementIds;
              }}
              onFilesChange={handleFilesChange}
              onApiReady={(api) => {
                apiRef.current = api;
              }}
              onPageLinkOpen={(pageId) => void handlePageLinkOpen(pageId)}
              onAppStateSummaryChange={(summary) => {
                // Written directly to the DOM (never React state) so a
                // 60fps smooth presentation transition never triggers a
                // re-render of this whole view — see
                // `WhiteboardCanvas.tsx`'s doc comment on why this
                // testing seam exists at all.
                const el = presentationContainerRef.current;
                if (!el) return;
                el.dataset.nnScrollX = String(summary.scrollX);
                el.dataset.nnScrollY = String(summary.scrollY);
                el.dataset.nnZoom = String(summary.zoom);
                el.dataset.nnActiveTool = summary.activeTool;
                el.dataset.nnViewMode = String(summary.viewModeEnabled);
                el.dataset.nnSelectedCount = String(summary.selectedCount);
              }}
              theme={resolvedTheme}
              viewModeEnabled={activePresentation !== null ? true : wasViewModeEnabledBeforePresentationRef.current}
            />
          </Suspense>
        )}
        {activePresentation && apiRef.current && (
          <WhiteboardPresentation
            plan={activePresentation.plan}
            startSlideKey={activePresentation.startSlideKey}
            transitionMode={activePresentation.transitionMode}
            api={apiRef.current}
            elements={presentationSnapshotRef.current?.elements ?? []}
            originalSelectedElementIds={originalSelectedElementIdsRef.current}
            containerRef={presentationContainerRef}
            onExit={handleExitPresentation}
          />
        )}
      </div>
      <PresentationSetupPanel
        open={presentationSetupOpen}
        whiteboardId={whiteboardId ?? ""}
        whiteboardTitle={whiteboard?.title ?? "Whiteboard"}
        elements={presentationSnapshotRef.current?.elements ?? []}
        appState={presentationSnapshotRef.current?.appState ?? null}
        files={presentationSnapshotRef.current?.files ?? {}}
        preferredStartFrameId={preferredStartFrameIdRef.current}
        onClose={() => setPresentationSetupOpen(false)}
        onStartPresentation={handleStartPresentation}
      />
      <PageLinkPickerDialog
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onSelect={(page) => void handleSelectPageForLink(page)}
      />
      <PageLinkPickerDialog
        open={onboardingLinkPickerOpen}
        onClose={() => setOnboardingLinkPickerOpen(false)}
        onSelect={(page) => void handleSelectPageForOnboardingLink(page)}
      />
      <TemplatePickerDialog
        open={onboardingTemplatePickerOpen}
        onClose={() => setOnboardingTemplatePickerOpen(false)}
        onSelect={(template: WhiteboardTemplate) => void handleOnboardingUseTemplate(template.sceneJson)}
        userTemplates={userTemplatesResult.listState.status === "success" ? userTemplatesResult.listState.data : []}
        onSelectUserTemplate={(template) => void handleOnboardingUseTemplate(template.sceneJson)}
      />
      <WhiteboardShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <WhiteboardExportDialog
        open={exportDialogOpen}
        elements={exportSnapshotRef.current?.elements ?? []}
        selectedElementIds={exportSnapshotRef.current?.selectedElementIds ?? {}}
        onClose={() => setExportDialogOpen(false)}
        onExport={(options) => handleAdvancedExport(options)}
      />
    </div>
  );
}
