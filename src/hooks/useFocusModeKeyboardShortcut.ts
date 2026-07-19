import { useEffect } from "react";
import { useUiStore } from "../state/uiStore";

/**
 * `Cmd/Ctrl+Shift+F` toggles Focus Mode; `Escape` exits it — but only
 * when nothing else has a stronger claim on that same keypress. See
 * docs/FOCUS_AND_READING_MODE.md "Keyboard Shortcut".
 *
 * No shortcut collision existed to check against: before this hook,
 * NexaNote registered zero global (`window`-level) keyboard shortcuts
 * anywhere — every existing `Escape` handler
 * (`ConfirmationDialog`/`SidePanel`/`PageExportMenu`/`EditablePageTitle`/
 * the PDF viewer overlay) is local to that one component's own mounted
 * DOM, not a `window` listener. Bubble-phase (not capture) is used
 * deliberately, and every guard below checks real DOM state at the
 * moment of the keypress rather than trying to track each of those
 * components' open/closed state centrally — this hook has no way to
 * know about a `useState`-local dialog otherwise.
 */
export function useFocusModeKeyboardShortcut() {
  const focusMode = useUiStore((s) => s.focusMode);
  const toggleFocusMode = useUiStore((s) => s.toggleFocusMode);
  const exitFocusMode = useUiStore((s) => s.exitFocusMode);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;

      if (mod && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        toggleFocusMode();
        return;
      }

      if (event.key === "Escape" && focusMode) {
        // A dialog/alertdialog/suggestion menu is open — let its own
        // local Escape handler close it first; Focus Mode stays on.
        if (document.querySelector('[role="dialog"], [role="alertdialog"], #bn-suggestion-menu')) {
          return;
        }
        // Focus is inside the Excalidraw canvas — Escape there means
        // "deselect/cancel the active tool," an Excalidraw-internal
        // concern this hook must not also react to.
        if ((document.activeElement as HTMLElement | null)?.closest(".excalidraw")) {
          return;
        }
        exitFocusMode();
      }
    }

    // Capture phase, deliberately: every existing local Escape handler
    // in this app (`SidePanel`, `ConfirmationDialog`, etc.) listens on
    // `document` in the bubble phase. For a native event, `document`
    // listeners fire before `window` listeners during the bubble phase
    // (window sits above document in the propagation chain) — so a
    // bubble-phase listener here would run *after* those had already
    // closed their dialog and removed it from the DOM, defeating the
    // `[role="dialog"]` guard below. The capture phase runs before
    // every bubble-phase listener anywhere, guaranteeing this check
    // sees the DOM exactly as it was at the moment Escape was pressed.
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [focusMode, toggleFocusMode, exitFocusMode]);
}
