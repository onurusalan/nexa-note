import { useCallback, useEffect, useRef, useState } from "react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { logDevError } from "../lib/errorMessages";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_DEBOUNCE_MS = 1500;
/** No more than one automatic history revision per this interval — see docs/WHITEBOARD_ARCHITECTURE.md "Automatic Revision Policy". */
const AUTOMATIC_REVISION_MIN_INTERVAL_MS = 5 * 60 * 1000;

async function computeSceneHash(sceneJson: string): Promise<string> {
  const bytes = new TextEncoder().encode(sceneJson);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface UseWhiteboardAutosaveResult {
  saveStatus: SaveStatus;
  /** Call on every Excalidraw `onChange` — debounced and hash-deduplicated internally. */
  notifyChange: (sceneJson: string) => void;
  /** Flushes any pending debounced save immediately — call before navigating away. */
  flush: () => Promise<void>;
}

/**
 * Debounced, hash-deduplicated autosave for one whiteboard's scene —
 * never saves on every pointer event. A separate, much longer interval
 * gates automatic history revisions, independent of the save debounce
 * itself. See docs/WHITEBOARD_ARCHITECTURE.md "Autosave".
 */
export function useWhiteboardAutosave(whiteboardId: string | null): UseWhiteboardAutosaveResult {
  const whiteboardRepository = useWhiteboardRepository();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSceneRef = useRef<string | null>(null);
  const lastSavedHashRef = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const doSave = useCallback(async () => {
    if (!whiteboardId || pendingSceneRef.current === null) return;
    const sceneJson = pendingSceneRef.current;
    pendingSceneRef.current = null;
    const hash = await computeSceneHash(sceneJson);
    if (hash === lastSavedHashRef.current) return; // unchanged since the last save — no-op

    setSaveStatus("saving");
    try {
      await whiteboardRepository.saveWhiteboardScene(whiteboardId, sceneJson, hash);
      lastSavedHashRef.current = hash;
      setSaveStatus("saved");
      // Best-effort, fire-and-forget: a missed automatic revision due to a
      // transient error is not worth surfacing to the user or retrying —
      // the scene itself is already safely saved above.
      whiteboardRepository
        .createAutomaticRevisionIfDue(whiteboardId, AUTOMATIC_REVISION_MIN_INTERVAL_MS)
        .catch((error: unknown) => logDevError("useWhiteboardAutosave.autoRevision", error));
    } catch (error) {
      logDevError("useWhiteboardAutosave.save", error);
      setSaveStatus("error");
    }
  }, [whiteboardId, whiteboardRepository]);

  const notifyChange = useCallback(
    (sceneJson: string) => {
      pendingSceneRef.current = sceneJson;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => void doSave(), AUTOSAVE_DEBOUNCE_MS);
    },
    [doSave],
  );

  const flush = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    await doSave();
  }, [doSave]);

  return { saveStatus, notifyChange, flush };
}
