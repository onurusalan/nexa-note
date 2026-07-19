import { Excalidraw, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

/**
 * Thin wrapper over Excalidraw's root component — see
 * docs/WHITEBOARD_ARCHITECTURE.md for the offline-safety audit this
 * wrapper enforces. Deliberately does not wire `isCollaborating`,
 * `onPointerUpdate`, or any live-share callback — Excalidraw has no
 * built-in backend of its own; without those props supplied, nothing
 * here can make a collaboration network call, by construction.
 */
export function WhiteboardCanvas({
  initialData,
  onSceneChange,
  onApiReady,
  theme,
}: {
  initialData?: ExcalidrawInitialDataState | null;
  onSceneChange?: (sceneJson: string) => void;
  onApiReady?: (api: ExcalidrawImperativeAPI) => void;
  theme?: "light" | "dark";
}) {
  function handleChange(
    elements: readonly OrderedExcalidrawElement[],
    appState: AppState,
    files: BinaryFiles,
  ) {
    if (!onSceneChange) return;
    onSceneChange(serializeAsJSON(elements, appState, files, "database"));
  }

  return (
    <div className="h-full w-full">
      <Excalidraw
        excalidrawAPI={onApiReady}
        initialData={initialData}
        onChange={handleChange}
        theme={theme}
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
