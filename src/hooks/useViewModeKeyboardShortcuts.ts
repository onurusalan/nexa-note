import { useEffect } from "react";
import { useUiStore } from "../state/uiStore";

/**
 * `Cmd/Ctrl+Shift+F` toggles Focus Mode; `Escape` exits Reading Mode or
 * Focus Mode (Reading Mode first, if both are active — it's the more
 * content-specific of the two) — but only when nothing else has a
 * stronger claim on that same keypress. See
 * docs/FOCUS_AND_READING_MODE.md "Keyboard Shortcut". Reading Mode has
 * no dedicated keyboard shortcut of its own (per the directive: "a
 * safe shortcut, or View menu/command palette only" — there is no View
 * menu yet and the command palette is a later phase in this same
 * directive, so its real, working entry point today is the page-header
 * toggle button).
 *
 * No shortcut collision existed to check against: before this hook,
 * NexaNote registered zero global (`window`-level) keyboard shortcuts
 * anywhere — every existing `Escape` handler
 * (`ConfirmationDialog`/`SidePanel`/`PageExportMenu`/`EditablePageTitle`/
 * the PDF viewer overlay) is local to that one component's own mounted
 * DOM, not a `window` listener. Every guard below checks real DOM
 * state at the moment of the keypress rather than trying to track each
 * of those components' open/closed state centrally — this hook has no
 * way to know about a `useState`-local dialog otherwise.
 */
export function useViewModeKeyboardShortcuts() {
  const focusMode = useUiStore((s) => s.focusMode);
  const toggleFocusMode = useUiStore((s) => s.toggleFocusMode);
  const exitFocusMode = useUiStore((s) => s.exitFocusMode);
  const readingMode = useUiStore((s) => s.readingMode);
  const exitReadingMode = useUiStore((s) => s.exitReadingMode);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;

      if (mod && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        toggleFocusMode();
        return;
      }

      if (event.key === "Escape" && (focusMode || readingMode)) {
        // A dialog/alertdialog/suggestion menu/find-and-replace panel
        // is open — let its own local Escape handler close it first;
        // neither mode exits yet.
        if (
          document.querySelector(
            '[role="dialog"], [role="alertdialog"], #bn-suggestion-menu, [role="search"][aria-label="Find and replace"]',
          )
        ) {
          return;
        }
        // Focus is inside the Excalidraw canvas — Escape there means
        // "deselect/cancel the active tool," an Excalidraw-internal
        // concern this hook must not also react to.
        if ((document.activeElement as HTMLElement | null)?.closest(".excalidraw")) {
          return;
        }
        if (readingMode) {
          exitReadingMode();
        } else {
          exitFocusMode();
        }
      }
    }

    // Capture phase, deliberately: every existing local Escape handler
    // in this app (`SidePanel`, `ConfirmationDialog`, etc.) listens on
    // `document` in the bubble phase. For a native event, `document`
    // listeners fire before `window` listeners during the bubble phase
    // (window sits above document in the propagation chain) — so a
    // bubble-phase listener here would run *after* those had already
    // closed their dialog and removed it from the DOM, defeating the
    // `[role="dialog"]` guard above. The capture phase runs before
    // every bubble-phase listener anywhere, guaranteeing this check
    // sees the DOM exactly as it was at the moment Escape was pressed.
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [focusMode, toggleFocusMode, exitFocusMode, readingMode, exitReadingMode]);
}
