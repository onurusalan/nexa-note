import { Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { parsePageLink } from "../../lib/whiteboard/pageLink";

/**
 * Thin wrapper over Excalidraw's root component — see
 * docs/WHITEBOARD_ARCHITECTURE.md for the offline-safety audit this
 * wrapper enforces. Deliberately does not wire `isCollaborating`,
 * `onPointerUpdate`, or any live-share callback — Excalidraw has no
 * built-in backend of its own; without those props supplied, nothing
 * here can make a collaboration network call, by construction.
 */
export interface WhiteboardAppStateSummary {
  scrollX: number;
  scrollY: number;
  zoom: number;
  activeTool: string;
  viewModeEnabled: boolean;
  selectedCount: number;
}

export function WhiteboardCanvas({
  initialData,
  onSceneChange,
  onElementsChange,
  onSelectionChange,
  onFilesChange,
  onApiReady,
  onPageLinkOpen,
  onAppStateSummaryChange,
  theme,
  viewModeEnabled,
}: {
  initialData?: ExcalidrawInitialDataState | null;
  onSceneChange?: (sceneJson: string) => void;
  /**
   * Fired on every scene change with Excalidraw's own live element
   * array — cheap (no serialization), unlike `onSceneChange`'s
   * `serializeAsJSON` string. For callers that only need to inspect
   * element shape/count (e.g. the Phase 10 blank-whiteboard onboarding
   * visibility check) rather than the full persisted JSON.
   */
  onElementsChange?: (elements: readonly OrderedExcalidrawElement[]) => void;
  /**
   * Fired on every scene change with the currently selected element ids
   * — the caller should track this reactively (e.g. in a ref) rather
   * than calling `ExcalidrawImperativeAPI.getAppState()` fresh at a
   * later point in time (a click on a toolbar button *outside* the
   * canvas can itself clear Excalidraw's selection before an external
   * handler gets a chance to read it — a real, reproducible timing
   * issue found while building the page-link feature, not a
   * hypothetical). See docs/WHITEBOARD_ARCHITECTURE.md "Page Links".
   */
  onSelectionChange?: (selectedElementIds: Readonly<Record<string, boolean>>) => void;
  /**
   * Fired on every scene change with Excalidraw's own in-memory
   * `BinaryFiles` map (pasted/dropped local images). `scene_json` never
   * persists this (see `serializeAsJSON(..., "database")` above), so the
   * caller is responsible for persisting any new file it doesn't
   * already know about — see docs/WHITEBOARD_ARCHITECTURE.md "Local
   * Images".
   */
  onFilesChange?: (files: BinaryFiles) => void;
  onApiReady?: (api: ExcalidrawImperativeAPI) => void;
  /** Called when the user clicks an element whose link is a `nexanote://page/<uuid>` reference. Any other link (a real external URL) is never opened — see `parsePageLink`. */
  onPageLinkOpen?: (pageId: string) => void;
  /**
   * Phase 12 — a cheap, plain-number summary of viewport/tool appState
   * (never the full `AppState` object, never scene content), fired on
   * every change. Exists as a deliberate, minimal testing seam: e2e
   * coverage for presentation-mode viewport/selection/tool restoration
   * has no other way to observe internal Excalidraw state (a single
   * `<canvas>`, not per-element DOM) — see
   * docs/WHITEBOARD_PRESENTATION_MODE.md "Testing". Harmless to leave
   * wired in production; it's just numbers/strings already visible
   * in-app via the canvas itself.
   */
  onAppStateSummaryChange?: (summary: WhiteboardAppStateSummary) => void;
  theme?: "light" | "dark";
  /** Phase 12 — Excalidraw's own real view-mode: blocks every editing action (draw/move/resize/delete/type/…) at the source, not via an overlay or `pointer-events: none`. See docs/WHITEBOARD_PRESENTATION_MODE.md "Read-only guarantee". */
  viewModeEnabled?: boolean;
}) {
  function handleChange(
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
  ) {
    onSelectionChange?.(appState.selectedElementIds);
    onFilesChange?.(files);
    onElementsChange?.(elements);
    onAppStateSummaryChange?.({
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom.value,
      activeTool: appState.activeTool.type,
      viewModeEnabled: appState.viewModeEnabled,
      selectedCount: Object.values(appState.selectedElementIds).filter(Boolean).length,
    });
    if (!onSceneChange) return;
    onSceneChange(serializeAsJSON(elements, appState, files, "database"));
  }

  const handleLinkOpen: NonNullable<ExcalidrawProps["onLinkOpen"]> = (element, event) => {
    // Prevent Excalidraw's default behavior (opening the link in a new
    // browser tab via `window.open`) unconditionally — internal page
    // links are handled explicitly below; every other link (a real
    // external URL) is deliberately never opened at all in this phase.
    event.preventDefault();
    const pageId = parsePageLink(element.link);
    if (pageId && onPageLinkOpen) {
      onPageLinkOpen(pageId);
    }
  };

  return (
    <div className="h-full w-full">
      <Excalidraw
        excalidrawAPI={onApiReady}
        initialData={initialData}
        onChange={handleChange}
        onLinkOpen={handleLinkOpen}
        theme={theme}
        viewModeEnabled={viewModeEnabled}
        UIOptions={{
          canvasActions: {
            saveToActiveFile: false,
            loadScene: false,
            export: false,
            saveAsImage: false,
            toggleTheme: false,
            clearCanvas: true,
          },
        }}
      />
    </div>
  );
}
