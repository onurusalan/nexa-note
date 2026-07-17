export type AutosaveStatus = "idle" | "saving" | "saved" | "unsaved" | "error";

export interface AutosaveController<T> {
  /** Records a new value from the caller (e.g. an editor `onChange`) and (re)starts the debounce timer if it differs from what's already saved. */
  notifyChange(value: T): void;
  /** Cancels any pending debounce and immediately attempts to save the latest known value. Fire-and-forget — does not return a promise, since callers (page-switch/unmount) cannot block on it. */
  flush(): void;
  /** Stops the controller: cancels pending timers and suppresses all further status callbacks (including from a save already in flight when this is called). */
  dispose(): void;
}

export interface AutosaveControllerOptions<T> {
  /** Milliseconds of inactivity after the last `notifyChange` before a save fires. See docs/EDITOR_ARCHITECTURE.md "Debounced Autosave" for the chosen value and rationale. */
  debounceMs: number;
  /** The value already persisted when this controller was created (e.g. the just-loaded document) — seeds the "nothing to save yet" baseline so hydration never triggers a save. */
  initialValue: T;
  /** Deterministic string form of a value, used both to detect real changes and to dedupe identical saves. */
  serialize: (value: T) => string;
  /** Persists a value. Rejecting does not lose `value` — it stays the controller's `latestValue` and is retried on the next `notifyChange` or `flush`. */
  save: (value: T) => Promise<void>;
  onStatusChange: (status: AutosaveStatus, errorMessage: string | null) => void;
}

/**
 * Page-scoped debounced autosave state machine. Framework-agnostic (no
 * React) so it can be unit tested directly with fake timers — see
 * `src/lib/__tests__/autosaveController.test.ts`. `src/hooks/
 * usePageContentAutosave.ts` is the thin React wrapper that owns one
 * instance per currently-open page.
 *
 * Concurrency policy (docs/EDITOR_ARCHITECTURE.md "Save Concurrency and
 * Ordering"): at most one save is ever in flight. A `notifyChange` or
 * `flush` that arrives while a save is already running does not start a
 * second overlapping save — it sets a "save again" flag consumed the
 * instant the in-flight save settles, at which point the *current*
 * `latestValue` (not whatever was in flight) is saved. Because saves are
 * strictly sequential this way, an in-flight completion can never
 * overwrite newer content with older content — there is only ever one
 * write "in the air" at a time, and it is always retried against the
 * latest value if it's gone stale by the time it starts.
 */
export function createAutosaveController<T>(
  options: AutosaveControllerOptions<T>,
): AutosaveController<T> {
  const { debounceMs, serialize, save, onStatusChange } = options;

  let latestValue: T = options.initialValue;
  let lastSavedSerialized: string = serialize(options.initialValue);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let saveAgainRequested = false;
  let disposed = false;

  function clearTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function scheduleSave(): void {
    clearTimer();
    timer = setTimeout(() => {
      timer = undefined;
      void performSave();
    }, debounceMs);
  }

  async function performSave(): Promise<void> {
    if (disposed) return;

    const serialized = serialize(latestValue);
    if (serialized === lastSavedSerialized) {
      onStatusChange("saved", null);
      return;
    }
    if (saving) {
      saveAgainRequested = true;
      return;
    }

    saving = true;
    onStatusChange("saving", null);
    const valueToSave = latestValue;
    const serializedToSave = serialized;

    try {
      await save(valueToSave);
      if (disposed) return;
      lastSavedSerialized = serializedToSave;
      onStatusChange("saved", null);
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : "Could not save";
      onStatusChange("error", message);
    } finally {
      saving = false;
      if (!disposed && saveAgainRequested) {
        saveAgainRequested = false;
        void performSave();
      }
    }
  }

  return {
    notifyChange(value) {
      if (disposed) return;
      latestValue = value;

      if (serialize(value) === lastSavedSerialized) {
        // Back to the last-saved state (e.g. an undo) — nothing to do,
        // and no need to wait out a debounce that would just no-op.
        clearTimer();
        onStatusChange("saved", null);
        return;
      }

      onStatusChange("unsaved", null);
      scheduleSave();
    },
    flush() {
      if (disposed) return;
      clearTimer();
      void performSave();
    },
    dispose() {
      disposed = true;
      clearTimer();
    },
  };
}
