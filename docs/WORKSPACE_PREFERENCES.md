# Workspace Preferences (Phase D.2)

Local, device-only UI settings — never page content, never SQLite, never
synced, never included in a backup or export. Restoring a backup or
opening the workspace on a different machine never carries any of this
along, which is correct: these describe how *this* device's window
looks, not the workspace's actual content.

## Storage

A single namespaced `localStorage` record:

```
nexanote.workspace-preferences.v1
```

(`WORKSPACE_PREFERENCES_STORAGE_KEY` in `src/settings/workspacePreferences.ts`.)

Theme (light/dark/system) is a separate, older key (`nexanote:theme`,
`src/lib/theme.ts`, Phase D.1) — kept apart deliberately so the anti-flash
inline script in `index.html`, which must stay dependency-free and run
synchronously in `<head>` before any other module loads, doesn't need to
know about a second, larger, versioned schema.

### Schema

```ts
interface WorkspacePreferences {
  schemaVersion: 1;
  fontSize: "small" | "default" | "large";
  pageWidth: "narrow" | "normal" | "wide" | "full";
  sidebarCollapsed: boolean;
  showBreadcrumbs: boolean;
  spellcheckEnabled: boolean;
  motionPreference: "system" | "reduce" | "full";
  contentPosition: "centered" | "left";
  showTableOfContents: boolean;
}
```

Defaults: `default` font size, `normal` page width, `centered` content
position, sidebar expanded, breadcrumbs shown, spellcheck on, motion
`system`, table of contents collapsed (`showTableOfContents: false`).

### Validation and recovery

`normalizeWorkspacePreferences` (in `workspacePreferences.ts`) validates
**field by field**: a corrupt or wrong-typed value in one field falls back
to that field's individual default rather than discarding the whole
record — a bad `fontSize` shouldn't also cost the user their `pageWidth`.
Unknown fields (from a future schema version, or a hand-edited value) are
silently dropped. Corrupt/non-JSON storage, or `localStorage` being
unavailable entirely, falls back to all defaults. There's only one schema
version so far; a future `schemaVersion: 2` would branch inside that same
function rather than changing its shape.

Not implemented in this slice, deliberately excluded from the schema so no
migration is owed later (see "no speculative schema" precedent in
`src/db/migrations/0001_init.ts`): `sidebarWidth`/`rightPanelWidth`
drag-resize, `showPageMetadata` — these depend on a feature (page
metadata) that doesn't exist yet. `contentPosition` and
`showTableOfContents` were added in later sessions — see
[CONTENT_POSITIONING.md](CONTENT_POSITIONING.md) and
[TABLE_OF_CONTENTS.md](TABLE_OF_CONTENTS.md).

## Font size

Applied as `data-font-size="small"|"default"|"large"` on the editor's own
root wrapper (`src/components/editor/BlockNoteEditor.tsx`), scoped by CSS
to `.bn-editor` only (`src/App.css`). Deliberately **not** applied to:
icons, PDF canvas rendering, native dialog text, or (beyond a small 0.9em
ratio) code blocks — scaling those disproportionately would look broken
rather than more readable.

## Page width

Presets, in CSS pixels (`PAGE_WIDTH_MAX_WIDTH_PX` in
`workspacePreferences.ts`):

| Preset | Max width |
|---|---|
| Narrow | 680px |
| Normal | 840px |
| Wide | 1080px |
| Full | none (fills available width with 32px/`px-8` side margins) |

This is a **global** preference now, not per-page. The Phase 2B
implementation (`PageWidthToggle`) was a per-session, per-page override
with only two states (normal/full); it never had a real use case distinct
from "the last width I picked," so Phase D.2 promotes it to one persisted
default, applied via an inline `maxWidth` style rather than a fixed
Tailwind class (since there are now four numeric presets instead of two
fixed keyword classes).

## Content position

`centered` (default) or `left` — see [CONTENT_POSITIONING.md](CONTENT_POSITIONING.md)
for the full feature, including the shared `PageContentColumn`
component that keeps the breadcrumb/title/metadata/editor on the same
horizontal axis. Ignored entirely at `pageWidth: "full"`.

## Sidebar collapsed

Promoted from `src/state/uiStore.ts` (ephemeral, Phase 2B) to
`src/settings/workspacePreferencesStore.ts` (persisted, Phase D.2).
`uiStore` keeps only genuinely session-only state now (right-panel
collapsed, expanded tree nodes) — nothing a user has ever asked to
survive a restart.

Sidebar **width** drag-resize (D.2.6 in the originating brief) is
deliberately **not implemented this slice** — see "Known limitations"
below.

## Breadcrumbs

`showBreadcrumbs: false` doesn't remove the breadcrumb `<nav>` from the
DOM — it switches its class to Tailwind's `sr-only` utility, so page
context remains available to screen readers and no empty vertical gap
appears (removing the element would either do that, or require
conditional layout to avoid it). Page title above it remains the visible
wayfinding cue. Note: `sr-only` elements still count as "visible" under
Playwright's non-empty-bounding-box definition of visibility — tests
assert the actual CSS (`width: 1px`, `overflow: hidden`) rather than
`toBeVisible()`.

## Spellcheck

BlockNote/ProseMirror expose no first-class spellcheck prop. The reliable
control point is the native `spellcheck` HTML attribute on the actual
`[contenteditable="true"]` DOM node BlockNote renders — set imperatively
in a `useEffect` in `BlockNoteEditor.tsx` rather than through a
(nonexistent) component prop. Also applied to the page-title rename input
(`EditablePageTitle.tsx`).

**Known limitation**: this applies uniformly to the whole editor,
including code blocks. Excluding code blocks specifically would require a
`MutationObserver`-driven re-application every time a new code block is
inserted (spellcheck can be overridden per descendant element, but there's
no single stable DOM hook for "every code block, including ones inserted
later" without one) — judged disproportionate to this slice's value and
deferred rather than half-implemented.

## Motion

`motionPreference: "reduce"` sets `data-motion="reduce"` on `<html>`
(`src/settings/motion.ts`), and `src/App.css` mirrors the existing
`@media (prefers-reduced-motion: reduce)` rules (suggestion-menu
animation, sidebar width transition) as `[data-motion="reduce"]`
selectors — forcing the same effect even when the OS itself reports full
motion.

`"system"` sets no attribute at all, relying purely on the `@media` query
— deliberately not re-implemented with a second `matchMedia` listener
(unlike `src/state/themeStore.ts`, which needs one because theme has a
genuine three-way choice with a *visual* class to toggle either way).

`"full"` is **deliberately a no-op** beyond leaving the attribute absent:
it never forces motion back on against an OS-level reduced-motion
request. Silently overriding a user's system accessibility setting isn't
this preference's job — so if the OS asks for reduced motion, NexaNote
keeps respecting it even under "Full."

## Settings UI

`/settings` (`src/views/SettingsView.tsx`) groups controls into
Appearance (theme, font size, page width), Navigation (sidebar default
state, breadcrumbs), Editor (spellcheck), and Accessibility (motion).
"Reset workspace preferences" requires confirmation via the existing
`ConfirmationDialog` component and explicitly states that pages,
attachments, versions, and backups are unaffected — `reset()` only ever
touches the one `localStorage` key.

## Known limitations (deliberately deferred, not half-implemented)

- **Sidebar width drag-resize** and **right-panel width** are not
  implemented. The originating brief's own bounds (220–480px sidebar,
  320–720px right panel) presuppose pointer-capture drag handling,
  keyboard resize, and clamping logic substantial enough to be its own
  slice — adding a half-working drag handle would violate "no placeholder
  buttons for unfinished features." Sidebar collapse/expand (a toggle,
  not a resize) is fully implemented and persisted.
- **Startup anti-jump** beyond theme: font size, page width, and sidebar
  state are all applied from each store's *synchronous* module-load
  initial state (the same technique `themeStore.ts` uses) — since there's
  no server-rendered HTML to race against, React's first render already
  reflects the stored preference with no separate `<head>` script needed.
  Only theme has an explicit anti-flash script, because it's the one
  preference where even a single frame of the wrong background is
  visually jarring.
