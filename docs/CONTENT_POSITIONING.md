# NexaNote Content Positioning — Implemented

A workspace preference controlling the page content column's
horizontal position — `centered` (default, the app's existing
behavior) or `left` — distinct from the existing `pageWidth` preference
(narrow/normal/wide/full), which controls the column's *width*.

## Shared Content Axis

`src/components/layout/PageContentColumn.tsx` is the single component
every part of a page's header and body renders inside: breadcrumb,
title row, metadata row, and the editor itself
(`src/views/PageView.tsx`, `src/components/editor/BlockNoteEditor.tsx`).
Before this component existed, only `BlockNoteEditor.tsx`'s own private
wrapper applied `pageWidth`'s max-width — the breadcrumb/title/metadata
above it always spanned the *full* available width regardless of the
editor's own column, so at "Narrow" width the title could visually
extend well past where the text column actually ended. Both call sites
now derive their max-width/alignment from the exact same
`pageWidth`/`contentPosition` preference reads, so they can never drift
apart.

`pageWidth === "full"` ignores `contentPosition` entirely — a
full-width column has no "left" vs "centered" distinction, since it
already fills the available width.

`PageContentColumn` forwards its ref to the rendered element
(`forwardRef`) — `BlockNoteEditor.tsx` needs a real DOM node from this
exact column to set the `spellcheck` attribute on the contenteditable
it contains (see docs/EDITOR_ARCHITECTURE.md "Accessibility"), and
forwarding avoids introducing an extra wrapping `<div>` purely for that
purpose.

## Persistence

Added as one new field, `contentPosition: "centered" | "left"`
(default `"centered"`), to the existing versioned
`WorkspacePreferences` record (`src/settings/workspacePreferences.ts`)
— the same `localStorage`-only, per-device store `pageWidth`/`fontSize`
already use. `normalizeWorkspacePreferences` validates and falls back
per-field (an invalid stored value defaults to `"centered"` without
affecting any other preference), matching the existing pattern for
every other field. No SQLite table, no page-content field, no
migration — this is pure client-side UI preference, entirely separate
from a page's own `content_json`.

Changing it goes through `useWorkspacePreferencesStore`'s
`setContentPosition`, the same `persistAndSet` helper every other
preference setter uses — it writes to `localStorage` and updates the
in-memory Zustand store, and nothing else. There is no code path from
this store to the page repository, autosave controller, version
history, or recovery draft system, so a preference change structurally
cannot trigger an autosave, a page version, a recovery draft, or an
`updated_at` change.

## Settings UI

A new "Content position" `PillGroup` (`src/views/SettingsView.tsx`),
right below "Page width," using the exact same shared radio-pill
component every other preference in that view already uses — no new
UI pattern introduced. Included in the existing "Reset workspace
preferences" confirmation dialog's description.

## Testing

- **Vitest** (`src/settings/__tests__/workspacePreferences.test.ts`, 3
  new tests): defaults to `"centered"`; round-trips a valid value;
  falls back to `"centered"` for an invalid stored value.
- **Vitest** (`src/settings/__tests__/workspacePreferencesStore.test.ts`,
  2 new tests): `setContentPosition` updates state independently of
  other fields and persists; the store's own state surface has no side
  channel that could trigger a page-content write (a structural
  assertion, not just "it didn't happen this time").
- **Playwright** (`e2e/contentPositioning.spec.ts`, WebKit, 8 tests):
  the Settings control is present and defaults to Centered; the
  breadcrumb and editor share the exact same left edge and width in
  both left-aligned and centered modes (real bounding-box comparison,
  not just "no error"); the column width genuinely changes between
  Narrow and Wide in both position modes; Full width produces an
  identical layout for centered vs. left; the preference persists
  across navigating away and back; changing it never shows a
  "Saving…"/"Unsaved" status; a real network-request audit.

## Known Gap

Table-of-contents-header positioning (mentioned in the originating
directive) has no dedicated UI yet — table of contents itself is a
later phase in this directive's own priority order; when it ships, its
header will use this same `PageContentColumn` for consistency.
