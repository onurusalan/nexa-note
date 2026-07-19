# NexaNote Focus Mode and Reading Mode

Two separate, session-only view modes, both implemented. **Focus
Mode** hides structural chrome (sidebar, right details panel) while
keeping the page fully editable. **Reading Mode** is a distinct
read-only view of the editor itself — the two compose independently
(either, both, or neither can be active at once).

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

## Reading Mode

### State

`src/state/uiStore.ts`'s `readingMode: boolean` (plus
`enterReadingMode`/`exitReadingMode`/`toggleReadingMode`) — same
session-only field, never persisted, never auto-reopened. Deliberately
a separate field from Focus Mode's, not a shared "view mode" enum —
the two compose independently.

### Built-In Read-Only Support — Verified, Not Reimplemented

`@blocknote/react`'s `BlockNoteView` already has an `editable` prop
that sets `editor.isEditable`, and BlockNote's own core extensions
already gate themselves on it: `SideMenu` (drag handles),
`SuggestionMenu` (slash menu), `TableHandles`, and `Placeholder` all
check `isEditable` internally and self-disable — confirmed by reading
`node_modules/@blocknote/core/src/extensions/{SideMenu,SuggestionMenu,TableHandles,Placeholder}/*.ts`
before writing any code. `src/components/editor/BlockNoteEditor.tsx`
passes `editable={!readingMode}`, and additionally skips rendering
`SuggestionMenuController`/`SideMenuController`/
`FormattingToolbarController` entirely while `readingMode` is true —
defense-in-depth on top of BlockNote's own `isEditable` checks, and
what makes "no formatting toolbar, ever, while reading" independently
true regardless of BlockNote-internal behavior.

Setting `editable={false}` also makes the real DOM `contenteditable`
attribute `"false"` — which is what actually prevents block deletion,
drag-and-drop editing, and typing, at the browser level, not custom
NexaNote logic.

### Comfortable Line Height

`[data-reading-mode="true"] .bn-editor { line-height: 1.9; }` in
`src/App.css`, scoped exactly like the existing `[data-font-size]`
rules — `data-reading-mode` is set on the editor's own root wrapper in
`BlockNoteEditor.tsx`, never `<html>`, so it can never leak outside
the editor. Page width and content-position preferences are untouched
(Reading Mode renders inside the same `PageContentColumn` every other
mode does).

### Internal Links Stay Usable

While editing, links render as inert plain anchors — contenteditable
regions don't navigate on anchor click (see
[EDITOR_ARCHITECTURE.md](EDITOR_ARCHITECTURE.md) "Formatting and Link
Toolbars"). In Reading Mode, the content is no longer contenteditable,
so `BlockNoteEditor.tsx` adds a click handler: on a real link click,
it calls `preventDefault()` and opens the URL through
`@tauri-apps/plugin-opener`'s `openUrl` (dynamically imported, mirroring
the lazy-import discipline every other Excalidraw-adjacent import in
this file already follows) — the same "never a raw `window.open`"
mechanism the architecture doc's own "Formatting and Link Toolbars"
section predicted as the eventual approach. No new Tauri capability
was needed: `opener:default` was already granted (used previously by
Reveal-in-Finder/Open-externally attachment actions), and
`@tauri-apps/plugin-opener` was already a direct npm dependency,
unused in the frontend until this feature.

### Entry and Exit

A toggle button in `PageHeaderActions.tsx` (works both ways — "Enter
Reading Mode" / "Exit Reading Mode", with a real pressed state). No
dedicated keyboard shortcut of its own was added — Reading Mode has no
existing collision-free shortcut to claim, and per the directive's own
guidance ("a safe shortcut, or View menu/command palette only"),
there's no View menu yet and the command palette is a later phase in
this same directive; the page-header button is Reading Mode's real,
working entry point today. `Escape` does exit Reading Mode (see
`useViewModeKeyboardShortcuts` above) — when both Reading Mode and
Focus Mode are active, Escape exits Reading Mode first (the more
content-specific of the two), leaving Focus Mode on for a second
Escape press.

### Safety

No code path from `readingMode` reaches the autosave controller,
version history, or recovery draft system — the same structural
argument as Focus Mode's own safety guarantee (see `uiStore.ts`'s own
doc comment). `editable={false}` is what actually blocks typing/
deletion/drag-and-drop at the ProseMirror level, not a NexaNote-side
"is this allowed" check that could have a gap.

## Testing (Reading Mode)

- **Vitest** (`src/state/__tests__/uiStore.test.ts`, 3 new tests):
  defaults to `false`; works independently of Focus Mode; never
  written to `localStorage`.
- **Playwright** (`e2e/readingMode.spec.ts`, WebKit, 10 tests):
  entering makes the real DOM `contenteditable` attribute `"false"`
  and exiting restores `"true"`; the slash menu never opens; the
  formatting toolbar disappears even if text was selected right before
  entering; typing while reading never changes the document; page
  width/content position are preserved (real bounding-box comparison);
  Reading Mode and Focus Mode compose independently, including the
  Escape-priority order between them; no autosave/version/recovery
  side effect; both themes; a real link click opens via the mocked
  Tauri opener plugin rather than navigating the app itself; a real
  network-request audit.
