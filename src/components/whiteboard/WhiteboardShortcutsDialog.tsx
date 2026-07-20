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

/**
 * A small, read-only reference for whiteboard keyboard shortcuts —
 * only shortcuts this app actually implements (Excalidraw's own real
 * default keybindings; NexaNote adds no whiteboard-specific shortcut
 * of its own yet). Reuses `SidePanel`'s existing focus-trap/Escape/
 * backdrop/focus-return contract rather than a new dialog
 * implementation. See docs/WHITEBOARD_ONBOARDING.md.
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
    </SidePanel>
  );
}
