# NexaNote Focus Mode and Reading Mode

Two separate, session-only view modes. **Focus Mode** (implemented)
hides structural chrome (sidebar, right details panel) while keeping
the page fully editable. **Reading Mode** (a later phase in this same
directive) will be a distinct read-only mode — not documented here
yet; see `docs/SESSION_HANDOFF.md` for current phase status.

## Focus Mode

### State

`src/state/uiStore.ts`'s `focusMode: boolean` (plus `enterFocusMode`/
`exitFocusMode`/`toggleFocusMode`) — a plain Zustand field in the
existing, explicitly-documented "genuinely session-only, never
persisted" store (the same one `rightPanelCollapsed`/`expandedPageIds`
already live in). Never written to `localStorage`, never read back on
startup — entering Focus Mode and then reloading the app always comes
back with Focus Mode off.

### Layout Behavior

`src/components/layout/AppShell.tsx` conditionally skips rendering
`<Sidebar>` and `<RightContextPanel>` entirely while `focusMode` is
true — nothing about either component's own state
(`sidebarCollapsed`, `rightPanelCollapsed`) is read, mutated, or
"restored." This is a deliberate design choice: because neither
component's underlying preference/state is ever touched by Focus
Mode, exiting it always shows exactly the same layout as before
entering — there is no save/restore bookkeeping that could drift or
get lost.

The page's own header controls (title, Favorite, Version History,
Export, Move to Trash, and the Focus Mode toggle itself) stay visible
— only the app-level sidebar and right panel are considered
"nonessential navigation" for this feature. The editor, save-status
indicator, audio playback, PDF viewer, and embedded whiteboard
previews are all part of the routed page content (`<Outlet/>`, inside
`<main>`), which Focus Mode never touches.

### Entry and Exit

- **Enter**: an "Enter Focus Mode" button in `PageHeaderActions.tsx`
  (visible on a normal, non-trashed page in the normal layout).
- **Exit**: a dedicated `FocusModeToggle` (`src/components/layout/FocusModeToggle.tsx`)
  — a fixed-position button, rendered by `AppShell.tsx` **only while
  Focus Mode is active** — guarantees there's always an obvious,
  mouse-reachable way out once the sidebar (and its own controls) are
  hidden.
- **Keyboard**: `Cmd/Ctrl+Shift+F` toggles Focus Mode from anywhere;
  `Escape` exits it, but only when nothing else has a stronger claim
  on that keypress (see below). No existing shortcut collided with
  `Cmd/Ctrl+Shift+F` — before this feature, NexaNote registered zero
  global (`window`-level) keyboard shortcuts anywhere; every existing
  `Escape` handler (`ConfirmationDialog`, `SidePanel`, `PageExportMenu`,
  `EditablePageTitle`, the PDF viewer overlay) is local to that
  component's own mounted DOM.

### Escape Priority (`src/hooks/useFocusModeKeyboardShortcut.ts`)

Registered on `window` in the **capture phase**, deliberately: every
existing local Escape handler listens on `document` in the bubble
phase, and for a native event, `document` listeners fire *before*
`window` listeners during the bubble phase (window sits above document
in the propagation chain). A bubble-phase listener here would
therefore run *after* a dialog's own handler had already closed it and
removed it from the DOM — defeating the guard below. This was a real
bug found via a failing Playwright test, not a hypothetical: fixed by
switching to `{ capture: true }`, which runs before every bubble-phase
listener anywhere and guarantees the DOM is exactly as it was at the
moment Escape was pressed.

Before exiting Focus Mode on Escape, the handler checks real DOM state
(there is no central registry of every dialog/panel's open/closed
state to consult instead):

- If `[role="dialog"], [role="alertdialog"], #bn-suggestion-menu`
  exists anywhere in the DOM, that thing gets to close first — Focus
  Mode stays on for this keypress.
- If `document.activeElement` is inside `.excalidraw`, Escape is left
  entirely to Excalidraw's own internal handling (deselect/cancel the
  active tool) — Focus Mode is untouched.

## Testing

- **Vitest** (`src/state/__tests__/uiStore.test.ts`, 5 tests):
  defaults to `false`; `enterFocusMode`/`exitFocusMode`/
  `toggleFocusMode`; entering/exiting never touches
  `rightPanelCollapsed` or any other field; never written to
  `localStorage`.
- **Playwright** (`e2e/focusMode.spec.ts`, WebKit, 10 tests): entering
  hides the sidebar and exiting restores it; the right details panel
  is hidden; `Cmd/Ctrl+Shift+F` toggles it; Escape exits when nothing
  else is open; Escape closes an open Version History dialog *first*,
  without also exiting Focus Mode on that same keypress (the real bug
  above, now covered); the active page/editor content/save status
  survive entering; theme switching still works; no autosave is
  triggered by the toggle itself; it does not persist across a reload;
  a real network-request audit.
