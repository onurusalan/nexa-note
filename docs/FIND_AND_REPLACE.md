# NexaNote Current-Page Find and Replace

`Cmd/Ctrl+F` while a page editor is mounted opens a find/replace panel
scoped to that one page's document — never the browser/WebView's own
find overlay, and distinct from the global search planned for a later
phase of this directive.

## Entry Point and Scope

`Cmd/Ctrl+F` is handled by a component-local `window` "keydown"
listener registered inside `BlockNoteEditor.tsx` (bubble phase) —
deliberately *not* in the app-wide `useViewModeKeyboardShortcuts`
hook, since find/replace only makes sense while a page editor is
actually mounted. Pressing it opens `FindReplacePanel`, a floating
`role="search"` bar (`aria-label="Find and replace"`) anchored to the
top-right of the editor.

## Matching Logic

`src/lib/editor/findReplace.ts` is a pure, ProseMirror-independent
module: `findMatches(text, query, options)` returns `{start, end}`
offsets into a plain string, given `caseSensitive`/`wholeWord`
options. It underpins both the editor integration and 18 standalone
Vitest unit tests (`findReplace.test.ts`).

- **Case folding** uses `text.toLocaleLowerCase("tr")`, not plain
  `.toLowerCase()` — the Turkish locale correctly folds `İ`→`i` and
  `I`→`ı` (English rules would instead produce an incorrect
  `İ`→combining `i̇` sequence and `I`→`i`). Verified case-insensitively
  finding `İstanbul`/`istanbul`/`İSTANBUL` as the same word, and
  case-sensitively telling `İ` (dotted capital) apart from ASCII `I`
  (dotless).
- **Whole-word boundaries** use a Unicode-aware `/[\p{L}\p{N}_]/u`
  test instead of regex `\b` (which is ASCII-only and would treat
  Turkish letters like `ı`, `ş`, `ğ`, `ü`, `ö`, `ç` as non-word
  characters, breaking whole-word matching on real Turkish text).

## Document Integration

`src/lib/editor/findReplaceExtension.ts` bridges the pure matcher to
a live ProseMirror document:

- `buildDocumentIndex(doc)` walks `doc.descendants()`, building one
  continuous search string with a parallel position map. It skips the
  subtree of any block in `NON_SEARCHABLE_BLOCK_TYPES` (`image`,
  `pdf`, `genericFile`, `audioNote`, `whiteboardNote`) — these blocks
  have no text content in the schema (`content: "none"`), so this
  walk can only ever read real editable text, never a runtime button
  label, attachment UUID, or internal file path. A `"\n"` separator is
  inserted between block-level nodes so a match can never span two
  unrelated blocks.
- `computeDocumentMatches(doc, query, options)` runs the pure matcher
  over that index and maps character offsets back to real ProseMirror
  `{from, to}` positions.
- A ProseMirror `Plugin` (`findReplacePluginKey`) holds
  `{decorations, matches, currentIndex}` as plugin state, applying
  runtime-only `Decoration.inline` highlights — `.nn-find-match` for
  every match, `.nn-find-match-current` for the active one (see
  `App.css`). These decorations are never written into the page's
  JSON document; they exist purely in the live ProseMirror view and
  vanish the moment the panel closes or the page changes.

## React Hook

`src/hooks/useFindReplace.ts` owns panel state (open/query/replace
text/case-sensitive/whole-word/current index) and drives the plugin
via `editor.transact((tr) => tr.setMeta(findReplacePluginKey, ...))`.
Matches recompute whenever the query, case-sensitivity, or whole-word
option changes (or the panel opens) — not on every unrelated
keystroke elsewhere in the document, matching a browser find bar's own
behavior of not live-tracking edits outside the search itself.

## Replace

`replaceCurrent`/`replaceAll` use ProseMirror's own
`tr.insertText(replacement, from, to)` — the same mechanism used when
typing over a selection, which preserves the marks common across the
replaced range (bold, italic, links, etc. survive a replace). This is
the standard, well-tested ProseMirror path, not a hand-rolled
mark-copying hack.

`replaceAll` iterates matches in **reverse document order** within a
single transaction, so replacing a later match never shifts the
position of an earlier one still pending in the same operation.

Replace is disabled (and the panel says so) whenever the editor is
not editable — Reading Mode and history/version preview both set
`editable={false}`, so `FindReplacePanel` renders "Replace is
unavailable while reading." and hides the replace controls entirely.
Find and highlighting still work read-only, same as a real browser
find bar.

## Search Scope

Searched: paragraphs, headings, bulleted/numbered/checklist items,
quotes, code blocks, table cells. Never searched, structurally, by
virtue of the schema-based `doc.descendants()` walk: attachment UUIDs,
whiteboard IDs, internal page URIs, file paths, runtime button labels
("Click to upload a file"), hidden metadata, recovery drafts, page
version JSON, or search indexes.

## Keyboard and Escape Priority

`Enter` moves to the next match, `Shift+Enter` to the previous.
`Escape` closes the panel. `useViewModeKeyboardShortcuts.ts`'s
dialog-priority guard (used to keep Focus/Reading Mode's own Escape
handling from firing underneath an open dialog) was extended to also
recognize `[role="search"][aria-label="Find and replace"]`, so
pressing Escape while the find panel is open closes the panel first
without also exiting Focus Mode on the same keypress.

## Testing

- `src/lib/editor/__tests__/findReplace.test.ts` — 18 Vitest unit
  tests: case sensitivity, whole-word matching, overlapping matches,
  and the full set of Turkish Unicode cases required by this
  directive (İstanbul/istanbul/İSTANBUL, ışık, süreç, individual
  ş/ğ/ı/İ, case-sensitive İ-vs-I, mixed Turkish/English text).
- `e2e/findAndReplace.spec.ts` — 17 Playwright tests covering opening
  via Cmd/Ctrl+F, match highlighting and counting, Next/Previous
  cycling and wraparound, case-sensitive and whole-word toggles,
  Replace (with undo) and Replace All, bold-formatting preservation
  across a replace, attachment-content exclusion, Escape-vs-Focus-Mode
  priority, Reading-Mode replace-disabled, a dedicated Turkish Unicode
  suite, and a no-external-network-requests audit.
