import { SidePanel } from "../ui/SidePanel";

export interface WhiteboardShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: readonly { action: string; keys: string }[] = [
  { action: "Select tool", keys: "V or 1" },
  { action: "Hand / pan", keys: "H" },
  { action: "Rectangle", keys: "R or 2" },
  { action: "Arrow", keys: "A or 5" },
  { action: "Text", keys: "T or 8" },
  { action: "Duplicate", keys: "Cmd/Ctrl+D" },
  { action: "Undo", keys: "Cmd/Ctrl+Z" },
  { action: "Redo", keys: "Cmd/Ctrl+Shift+Z" },
  { action: "Delete selection", keys: "Delete or Backspace" },
  { action: "Zoom to fit", keys: "Shift+1" },
];

const PRESENTATION_SHORTCUTS: readonly { action: string; keys: string }[] = [
  { action: "Next slide (presentation)", keys: "→ / ↓ / Page Down / Space" },
  { action: "Previous slide (presentation)", keys: "← / ↑ / Page Up / Shift+Space" },
  { action: "First slide (presentation)", keys: "Home" },
  { action: "Last slide (presentation)", keys: "End" },
  { action: "Toggle fullscreen (presentation)", keys: "F" },
  { action: "Show/hide controls (presentation)", keys: "H" },
  { action: "Slide navigator (presentation)", keys: "G" },
  { action: "Exit presentation", keys: "Escape" },
];

/**
 * A small, read-only reference for whiteboard keyboard shortcuts —
 * only shortcuts this app actually implements (Excalidraw's own real
 * default keybindings, plus Phase 12's real presentation-mode
 * shortcuts; never an aspirational/unimplemented one). Reuses
 * `SidePanel`'s existing focus-trap/Escape/backdrop/focus-return
 * contract rather than a new dialog implementation. See
 * docs/WHITEBOARD_ONBOARDING.md and
 * docs/WHITEBOARD_PRESENTATION_MODE.md.
 */
export function WhiteboardShortcutsDialog({ open, onClose }: WhiteboardShortcutsDialogProps) {
  return (
    <SidePanel open={open} titleId="whiteboard-shortcuts-title" title="Keyboard shortcuts" onClose={onClose}>
      <ul className="flex flex-col gap-2 text-sm">
        {SHORTCUTS.map((shortcut) => (
          <li key={shortcut.action} className="flex items-center justify-between gap-3">
            <span className="text-foreground">{shortcut.action}</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              {shortcut.keys}
            </kbd>
          </li>
        ))}
      </ul>
      <h3 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Presentation</h3>
      <ul className="flex flex-col gap-2 text-sm">
        {PRESENTATION_SHORTCUTS.map((shortcut) => (
          <li key={shortcut.action} className="flex items-center justify-between gap-3">
            <span className="text-foreground">{shortcut.action}</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              {shortcut.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </SidePanel>
  );
}
