# NexaNote Table of Contents

A collapsible panel, derived live from a page's H1-H3 headings —
never stored, never affecting autosave, versions, recovery drafts, or
`updated_at`.

## Toggle and Preference

An icon button (`aria-label="Show/Hide table of contents"`) sits in
the editor's top row, next to the page width toggle. It flips
`showTableOfContents`, a new field on `WorkspacePreferences`
(`src/settings/workspacePreferences.ts`) — a plain, versioned,
`localStorage`-only preference, the same category `pageWidth`/
`contentPosition` already live in. Defaults to `false` (collapsed) so
a page with no headings doesn't show an empty panel on first open.
Toggling it, or clicking an entry, never touches page content, the
autosave controller, `page_versions`, or recovery drafts — verified by
`e2e/tableOfContents.spec.ts`'s "does not trigger autosave, a version,
or a recovery draft" test asserting the save-status indicator never
leaves its current state.

## Deriving Headings

`src/lib/editor/tableOfContents.ts` — a pure function,
`extractHeadings(blocks)`, walking the block tree (including nested
children) collecting `heading` blocks whose `props.level` is 1, 2, or
3. Heading text is flattened via `extractInlineText` (exported from
`pageContentCodec.ts`, the same function `extractPlainText` already
uses for FTS-adjacent plain-text extraction — one implementation, not
two divergent ones).

- **Empty headings are skipped** — a heading with no text, or only
  whitespace, contributes nothing to the list (there's nothing
  meaningful to show, and nowhere useful to scroll to).
- **Duplicate heading text is kept as separate entries** — each
  heading block has its own unique BlockNote `id`, so two headings
  both titled "Notes" appear as two list items, each correctly
  scrolling to its own occurrence.
- **Nested hierarchy** is represented by indentation proportional to
  `level` in `TableOfContentsPanel.tsx` — no separate tree data
  structure is built; a flat, ordered list with a `level` per entry is
  sufficient and simpler to keep in sync with document order.

## Live Updates

`src/hooks/useTableOfContents.ts` seeds its entry list from the
editor's `initialBlocks` at mount, then recomputes on every
`onChange` alongside the existing autosave and recovery-draft
notifiers in `BlockNoteEditor.tsx`. `extractHeadings` is a cheap,
synchronous document walk — recomputing it on every keystroke needs no
debouncing, hashing, or cancellation guard for documents of the size
NexaNote pages realistically reach; there is no async work in this
path.

## Click-to-Scroll

`goToHeading(id)` calls `editor.setTextCursorPosition(id, "start")`
and `editor.focus()` (BlockNote's own public cursor API), then queries
the live DOM for `[data-id="<id>"]` (the attribute BlockNote already
stamps onto every rendered block) and calls `scrollIntoView({
behavior: "smooth", block: "start" })`. No custom position tracking or
virtual scrolling is involved.

## Keyboard Navigation

Each entry is a `<button data-toc-entry>`; `ArrowDown`/`ArrowUp`
inside the list move focus between entries (wrapping at either end),
`Enter`/`Space` activate the focused entry via native button
semantics — no custom key handling needed for activation.

## Focus Mode and Reading Mode

- **Focus Mode**: the panel's *rendering* is gated on `!focusMode` in
  `BlockNoteEditor.tsx` — the same "hide nonessential navigation
  chrome" treatment as the sidebar and right details panel (see
  `docs/FOCUS_AND_READING_MODE.md`). Only the rendering is
  suppressed; `showTableOfContents` itself is untouched, so the panel
  reappears exactly as it was the moment Focus Mode exits.
- **Reading Mode**: fully compatible — the panel still renders and
  `goToHeading` still works (it only moves the cursor and scrolls; it
  never inserts or edits text), letting a reader still jump between
  sections of a read-only page.

## History Preview

NexaNote's existing version-history preview (`VersionHistoryPanel.tsx`)
renders a plain-text-only summary of a historical version — it does
not mount a live `BlockNoteEditor` for historical content at all (see
`docs/VERSION_HISTORY_ARCHITECTURE.md`). Building a rich, navigable
table of contents against content that has no rich rendering to
navigate to would be disproportionate scope for this slice; this is a
known, honest gap rather than an unstated one — the table of contents
only exists for the page currently open in its live editor.

## Testing

- `src/lib/editor/__tests__/tableOfContents.test.ts` — 8 Vitest unit
  tests: no headings, ordered extraction, out-of-range level skipped,
  empty/whitespace-only heading skipped, duplicate text kept as
  separate entries, nested children, whitespace trimming.
- `e2e/tableOfContents.spec.ts` — 13 Playwright tests: default
  collapsed state, empty-state message, live population while typing,
  empty-heading exclusion, duplicate-heading handling, click-to-scroll
  moving the real cursor, arrow-key navigation, Focus Mode
  hide/restore, Reading Mode compatibility, no autosave/version/
  recovery side effect, both themes, preference persistence across
  reload, and a no-external-network-requests audit.
