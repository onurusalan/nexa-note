import { Focus } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { useUiStore } from "../../state/uiStore";

/**
 * Exits Focus Mode — see docs/FOCUS_AND_READING_MODE.md. Mounted
 * directly in `AppShell.tsx`, and only rendered while Focus Mode is
 * actually active: once the sidebar (and any per-page entry point
 * inside it) is hidden, there must still be an obvious, discoverable,
 * mouse-reachable way out — not just the `Cmd/Ctrl+Shift+F`/`Escape`
 * shortcuts. Entering Focus Mode has its own entry point in
 * `PageHeaderActions.tsx`, visible on a normal page in the normal
 * (non-focus) layout.
 */
export function FocusModeToggle() {
  const focusMode = useUiStore((s) => s.focusMode);
  const exitFocusMode = useUiStore((s) => s.exitFocusMode);

  if (!focusMode) return null;

  return (
    <IconButton
      label="Exit Focus Mode"
      active
      onClick={exitFocusMode}
      className="fixed right-3 top-3 z-40 bg-background shadow-sm"
    >
      <Focus aria-hidden="true" size={16} />
    </IconButton>
  );
}
