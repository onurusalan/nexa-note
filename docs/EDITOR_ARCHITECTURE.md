# NexaNote — Editor Architecture (Phase 2A + Phase 2B)

This document covers the real block editor: BlockNote integration,
content persistence, autosave, and the safety rules that keep it
consistent with the rest of NexaNote's architecture (see
docs/ARCHITECTURE.md for the app-wide picture). Phase 2A sections cover
the original basic editor; the "Phase 2B" heading below covers the
keyboard-bug fix and the polish/interaction work built on top of it. It
does not cover attachments, PDF, databases, calendar, AI, or any other
Phase 2C+ feature — none of those exist yet, except where a Phase C note
below explicitly says otherwise. Attachments/PDF: see
[ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md)/
[PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md). Version history and crash
recovery (Phase C, built directly on this document's autosave pipeline):
see [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) and
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).

## Packages and Licensing

`@blocknote/core`, `@blocknote/react`, `@blocknote/shadcn` (all `0.51.4`,
MPL-2.0). See docs/DEPENDENCIES.md "BlockNote Licensing" for the full
license analysis. No XL, AI, or commercial BlockNote package was
installed.

## Schema Version vs. Migration Version

Two independent version numbers exist and must not be confused:

- **Database migration version** (`schema_migrations` table, `src/db/
  migrationRunner.ts`) — versions the SQL table/column/trigger structure.
  Phase 2A added migration `0002_page_content_touch_trigger` (a trigger
  only; no column changes — see "Save Concurrency and Atomicity" below).
- **Editor content schema version** (`PAGE_CONTENT_SCHEMA_VERSION`, defined
  in `src/domain/page.ts` and re-exported from `src/domain/pageContent.ts`)
  — versions the *shape of `page_contents.content_json`* (currently: "a
  JSON array of BlockNote `Block` objects"). Currently `1`. A future
  BlockNote major version with an incompatible block format would bump
  this and require an application-layer content converter, independent of
  any database migration.

## Existing Empty-Content Compatibility

Phase 1A's `createPage` already wrote `schema_version = 1` and
`content_json = "[]"` for every new page. Phase 2A treats `[]` as exactly
"no content yet": `toInitialBlocks` (`src/lib/pageContentCodec.ts`) maps
an empty stored array to `undefined`, which tells BlockNote's
`useCreateBlockNote` to create its own default single-empty-paragraph
document rather than being handed a hand-crafted fake block. No
conversion migration was needed — every existing Phase 1 page opens
correctly in the Phase 2A editor with no schema change and no database
reset.

## Stored Content Format

`page_contents.content_json` is a JSON array of BlockNote `Block` objects,
serialized with `JSON.stringify` (`serializeBlocks`) and parsed with
`JSON.parse` inside a single controlled boundary (`parseStoredContent`),
both in `src/lib/pageContentCodec.ts`. Parsed JSON is structurally
validated with a Zod schema (`storedBlocksSchema` in `src/domain/
pageContent.ts`) before being handed to the editor or the plain-text
extractor — never assumed valid. The Zod check is deliberately
*structural* only (each element has `id`/`type`/`props`/`children`), not
an exhaustive per-block-type prop validator — BlockNote's own editor
construction is the final authority on true validity, and duplicating its
per-block-type rules here would be a maintenance burden with little
safety benefit. `.loose()` (Zod v4 passthrough) is used so unknown,
future-compatible fields on a block survive a read→write round trip
unmodified.

## Content Repository Boundary

`PageRepository` (`src/repositories/pageRepository.ts`) gained two
methods rather than a separate repository type, matching how the rest of
page-related persistence is already organized:

- `getPageContent(pageId)` — confirms the page exists, loads and
  validates its `page_contents` row, returns a `PageContent` domain
  object (parsed `blocks`, not a raw JSON string).
- `savePageContent({ pageId, blocks })` — confirms the page exists and is
  not trashed, serializes `blocks`, derives `plain_text` from `blocks`
  itself (**never** taken from the caller — one source of truth, no risk
  of a caller passing text that has drifted from the blocks actually
  being saved), and writes both plus `updated_at` in a single `UPDATE`.

Both throw the existing `AppError` subclasses
(`PageNotFoundError`/`PageTrashedError`/`ValidationError`) plus three new
ones added for content: `ContentNotFoundError`, `InvalidContentError`,
`UnsupportedSchemaVersionError` (`src/domain/errors.ts`).

## Save Concurrency and Atomicity (Why a Trigger)

The hotfix immediately preceding Phase 2A fixed a real bug:
`@tauri-apps/plugin-sql` uses a genuine connection pool with **no session
affinity across separate IPC calls** — a second `execute()` call is not
guaranteed to run on the same physical SQLite connection as the first,
which broke naive multi-statement transactions. `TauriSqlDriver`'s
`CallQueue` (`src/db/callQueue.ts`) serializes all calls to work around
this, and Phase 2A does not bypass it.

Saving body content needs to update both `page_contents` (content/plain
text/its own `updated_at`) and `pages.updated_at` (so "last edited" stays
accurate). Rather than adding a second app-level `UPDATE pages ...`
statement — which would need `withTransaction` to stay safe and
reintroduces exactly the class of risk the hotfix fixed — migration
`0002_page_content_touch_trigger` adds a SQLite `AFTER UPDATE` trigger on
`page_contents` that updates `pages.updated_at` as part of the *same*
statement execution as the triggering `UPDATE`. `savePageContent` is
therefore a single `execute()` call, with no multi-call transaction
needed for this operation. This was verified with a standalone
`node:sqlite` script before being adopted, and is covered by
`src/repositories/__tests__/pageContentRepository.test.ts`.

Within a single edit session, the debounced autosave controller
(`src/lib/autosaveController.ts`) also guarantees only one save is ever
in flight per page: a `notifyChange`/`flush` that arrives while a save is
running does not start a second overlapping save, it sets a "save again"
flag consumed the instant the in-flight save settles, saving whatever
`latestValue` is *at that moment* (not the value that was in flight).
Because saves are strictly sequential this way, an older save's
completion can never overwrite newer content — there is only ever one
write "in the air" per page.

## Debounced Autosave

`AUTOSAVE_DEBOUNCE_MS = 600` (`src/hooks/usePageContentAutosave.ts`),
chosen from the 500–800ms range: comfortably past a normal
inter-keystroke gap so a fast typist never triggers a save mid-word,
while still saving well within the "feels immediate" range once the user
pauses.

Status values (`AutosaveStatus`): `idle` (nothing changed since hydration
yet) → `unsaved` (a real edit happened) → `saving` → `saved`, or `error`
on failure. Rules:

- **No save on hydration.** The controller seeds its "already saved"
  baseline from `initialBlocks` at construction — the value just loaded
  from the repository — so `useCreateBlockNote`'s initial render, and any
  StrictMode double-invoke of the owning effect, can never itself trigger
  a write.
- **Identical content is never re-saved.** Every `notifyChange` and
  `performSave` compares the serialized value against the last-saved
  serialized value first; an undo back to the saved state, or a duplicate
  `onChange` firing with unchanged content, is a no-op.
- **A failed save keeps its content.** `latestValue` is never cleared on
  error; the next `notifyChange` (or a manual `flush`) retries with
  whatever is current at that point, not the value that failed.
- **Page-switch flush.** `usePageContentAutosave`'s effect cleanup calls
  `controller.flush()` before `dispose()`, a best-effort attempt to
  persist a pending debounced edit when leaving a page. This is **not** a
  guarantee — a `flush()` racing an abrupt application close cannot be
  awaited from a synchronous unmount. This is an honestly-documented,
  intentionally small remaining data-loss window; closing the window
  through a blocking "are you sure" confirmation was judged out of scope
  for Phase 2A (see docs/FEATURE_ROADMAP.md). **Phase C narrows this
  window further** without closing it: a second, independent, faster
  (1500ms) controller (`useRecoveryDraftAutosave`) writes a recovery draft
  on the same `onChange` — if the application is killed before the
  canonical 600ms save lands, the 1500ms draft write may still have landed
  moments earlier, and is detected/recoverable on the next page load. See
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#recovery-drafts).

**Phase C**: `usePageContentAutosave`'s `save` call was changed from
`repository.savePageContent({ pageId, blocks })` to
`versionRepository.savePageContentVersioned({ pageId, contentJson,
contentSchemaVersion, plainText, editorSessionId })` — the debounce/dedup/
concurrency machinery documented above is completely unchanged; only the
underlying repository call moved, to the atomic command that may also
insert an automatic version snapshot and clear the current editor
session's recovery draft. See
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md#atomic-save-architecture).
`pageRepository.savePageContent` itself still exists and is still used
directly by tests/seed data — only the live autosave call site changed.

## Editor Lifecycle

`PageView` renders `<PageBody key={page.id} page={page} />`
(`src/views/PageView.tsx`), and `PageBody` only renders
`<BlockNoteEditor>` once `usePageContent` has resolved successfully. The
`key={page.id}` is deliberate: navigating to a different page **remounts**
`PageBody` (and, once content re-loads, a fresh `BlockNoteEditor` and a
fresh autosave controller) rather than trying to swap content into a live
editor instance. This is what guarantees:

- Content from one page can never leak into another (there is no shared
  mutable editor state across pages — a new mount starts clean).
- React StrictMode's double-invoked effects stay safe — a duplicate mount
  starts from the same already-loaded `initialBlocks`, so it cannot desync
  from what's on screen, and per the autosave rules above, a duplicate
  mount's own flush-on-cleanup is a no-op (nothing changed since its own
  hydration).
- A trashed, not-found, or otherwise-unavailable page never creates an
  editor at all — `PageView` returns its error state before `PageBody`
  (and therefore the content hook and the editor) ever mounts.

## Content Loading Flow

For `/page/:pageId`, `usePage` (page metadata) must reach `success` before
`PageBody` mounts `usePageContent` (body content) — this ordering exists
specifically so an unavailable/trashed page is never briefly followed by
an empty editor before the page-level check catches up. `usePageContent`
states: `loading` → `success` (renders `BlockNoteEditor`) or `error` with
one of four reasons (`not-found`, `invalid-content`, `unsupported-schema`,
`error`), each rendered as the same safe `role="alert"` message — no raw
JSON, SQL, or stack trace ever reaches this text (see `toUserMessage` in
`src/lib/errorMessages.ts`).

## Corrupt-Content Safety

If `content_json` fails to parse or fails structural validation,
`getPageContent` throws `InvalidContentError` and the row is **never**
overwritten — there is no write path in the content-loading flow at all,
only a read. `PageBody` shows the safe error state instead of an editor;
the user can navigate away, and the underlying stored bytes are
untouched, so a future recovery/export workflow (not built in Phase 2A)
has something to work with. Covered by `pageContentRepository.test.ts`'s
"does not overwrite corrupt stored content while loading it".

## Plain-Text Extraction

`extractPlainText` (`src/lib/pageContentCodec.ts`) recursively walks each
block's `content` (inline text/link runs) and `children`, joining
extracted text with newlines. No BlockNote metadata (ids, types, props,
styles) or JSON ever appears in the output. This populates
`page_contents.plain_text` on every save, in preparation for a future
FTS5 search phase — no search index exists yet.

## Save-Status UI

`SaveStatusIndicator` (`src/components/editor/SaveStatusIndicator.tsx`)
is a compact `role="status"`/`aria-live="polite"` text label — not a
toast. It only changes on the meaningful transitions the autosave
controller emits (a real edit, a save starting, a save settling), so it
does not flash on every keystroke. On error, it shows the same
`toUserMessage`-derived safe copy used everywhere else in the app — never
raw SQL/plugin detail.

## Supported Blocks and Restricted Schema

`nexaNoteBlockSchema` (`src/lib/blockNoteSchema.ts`) is a custom
`BlockNoteSchema.create({ blockSpecs: { ... } })` containing: paragraph,
heading (levels 1–3, per BlockNote defaults), bullet list item, numbered
list item, check list item, toggle list item (added Phase 2B — see
below), quote, code block (with a curated language list, added Phase
2B — see "Code Block Language Policy"), divider, BlockNote's own official
`table` block (added Phase D.3 — see docs/EDITOR_FEATURE_AUDIT.md
"Table"), a custom local `image` block (added Phase 2C1 — see
docs/ATTACHMENT_ARCHITECTURE.md), and — added Phase B — two more custom
local blocks: `pdf` and `genericFile` (see docs/PDF_ARCHITECTURE.md, not
duplicated here). Inline formatting (bold/italic/underline/strike/inline
code/link) and BlockNote's built-in text alignment are unaffected — those
are style/props-level features of the included blocks, not separate
block types.

**Explicitly excluded from the schema**: `video`, `audio` (no attachment
kind exists for either), BlockNote's own stock `file` block type (a
custom `genericFile` type is used instead — see
docs/PDF_ARCHITECTURE.md "PDF Block Architecture" for why). Restricting
the *schema* —
rather than post-filtering the slash menu or formatting toolbar — is
what keeps every BlockNote-provided menu automatically free of
unsupported blocks: the default slash menu, the toolbar's
block-type-select, and drag-handle block-type conversion all enumerate
`editor.schema.blockSchema`, so an excluded block type cannot appear as a
broken/no-op menu item anywhere — there is no filtering logic to keep in
sync with the schema separately. (`pdf`/`genericFile` do need one small
piece of menu logic BlockNote's own dictionary doesn't provide — see
docs/PDF_ARCHITECTURE.md "Slash Menu" for why, unlike Image, they're not
auto-generated.)

Check list items are Phase 2A **content only** — a checked/unchecked
state stored in `props.checked` inside `content_json` like any other
block prop. They are not connected to any future task-management system,
have no due dates, and create no reminders.

## Visual Design

`BlockNoteView` (`@blocknote/shadcn`) is rendered with `theme="light"`
(explicit, matching the rest of the app, which is currently light-only —
no dark mode exists yet anywhere in NexaNote) inside a
`max-w-3xl mx-auto` container for a readable line length, within the
existing three-column shell. The package's own scoped CSS
(`@blocknote/shadcn/style.css`) is used as-is — no Notion branding, no
marketing header, no custom toolbar buttons beyond what BlockNote ships.

## Known Limitations (Honest, Phase 2A Scope)

- The page-switch/unmount flush is best-effort, not guaranteed — see
  "Debounced Autosave" above.
- No global search UI or FTS5 index consumes `plain_text` yet — it is
  populated for a future phase only.
- No dark mode for the editor (or the app generally).
- Large documents are not virtualized; Phase 2A targets typical
  note-length pages, not extremely large single-page documents.

---

# Phase 2B — Editor Polish and the Slash-Menu Keyboard Bug

## Slash-Menu Keyboard Bug — Root Cause and Fix

**Report**: typing `/` opened the slash menu and displayed commands, but
ArrowUp/ArrowDown appeared to do nothing, so Enter couldn't reliably
select a command with the keyboard alone.

**Investigation performed** (see the commit history for the exact
sequence): direct source inspection of BlockNote's keyboard-handling code
(`useSuggestionMenuKeyboardHandler`/`useSuggestionMenuKeyboardNavigation`
in `@blocknote/react`), confirmation that all three `@blocknote/*`
packages are the same version (`0.51.4`, ruling out a version mismatch),
confirmation that `react`/`react-dom` are fully deduped in
`node_modules` (ruling out a dual-React-instance context bug), a search
of the app's own code for any global `keydown` listener that could
intercept arrow keys before they reach the editor (none found — the only
`document`-level listener is `ConfirmationDialog`'s Escape handler, scoped
to when a dialog is open), and reading `@blocknote/shadcn`'s suggestion
menu item component (confirmed it is a plain styled `<div role="option">`
with no competing internal keyboard/focus logic, not a real Radix
`DropdownMenuItem`).

None of those explained the report. The actual reproduction came from
building a permanent Playwright/WebKit test fixture (`e2e/fixtures/`,
see "Browser Test Fixture and Playwright Suite" below) and instrumenting
the real DOM: **zero CSS rules matched `aria-selected` anywhere in the
page's stylesheets.** Root cause: Tailwind v4's automatic content
detection only scans this project's own `src/` tree — it does not scan
`node_modules`. `@blocknote/shadcn`'s suggestion-menu item component
builds its hover/selected states out of literal Tailwind utility class
strings (e.g. `aria-selected:bg-accent`) that live inside its own bundled
source, so Tailwind never generated CSS for them. The underlying
selection *state* was never broken — `aria-selected`/
`aria-activedescendant` updated correctly on every arrow-key press
(confirmed directly via DOM inspection before any fix) — only the CSS
that would make that state *visible* was silently missing, so a user
watching the screen saw no indication that anything had changed.

**Fix** (`src/App.css`):

```css
@source "../node_modules/@blocknote/shadcn/src/**/*.{ts,tsx}";
@source "../node_modules/@blocknote/react/src/**/*.{ts,tsx}";
```

`@source` is Tailwind v4's documented mechanism for telling it to scan
additional locations for utility classes — exactly the "pre-styled
third-party component library" scenario this is. Verified via the same
Playwright harness: before the fix, zero stylesheet rules mentioned
`aria-selected`; after, one rule exists and the selected slash-menu
item's computed `background-color` changes from `rgba(0,0,0,0)`
(transparent) to the accent color as arrow keys move the selection.

**A second, related visual issue** was found and fixed alongside it: even
with the CSS now generated, a *hovered* (but not keyboard-selected) item
and the *keyboard-selected* item both resolved to the exact same
`bg-accent` color — so a stationary mouse cursor over one item could
still visually mask which item arrow keys had actually selected. Fixed
with a small CSS override (also in `src/App.css`) that gives `:hover` a
distinctly lighter treatment (`--token-muted`) than the solid,
bold-weighted `[aria-selected="true"]` state — a UI clarity fix, not a
functional one; `filterSuggestionItems`/`selectedIndex` were never wrong.

**Verification performed**: a permanent Playwright/WebKit spec
(`e2e/slashMenu.spec.ts`) covers the exact reported scenario — open with
`/`, ArrowDown/ArrowUp move `aria-selected` and the visible highlight,
Enter inserts the selected block, Escape closes without inserting, typing
filters the list, and the hover/keyboard-selected states remain visually
distinct. All pass against real WebKit. Native Tauri WKWebView keystroke
injection was also attempted (AppleScript System Events) but was
inconclusive in this sandboxed environment — see "Manual Runtime
Verification" in the Phase 2B final report for exactly what that showed
and didn't show; the WebKit test suite is the verified evidence for this
fix, not a substitute claim of native verification that didn't happen.

## Browser Test Fixture and Playwright Suite

`e2e/fixtures/harness.html` + `harnessMain.tsx` mount the real app shell
(`AppRoutes`, real `BlockNoteEditor`, real `App.css`) with an in-memory
stub repository (no Tauri, no SQLite) — a **permanent** fixture, not a
one-off diagnostic (contrast with the ad-hoc `.mjs` scripts used during
the initial investigation, which were deleted once their findings were
encoded as permanent assertions in `e2e/*.spec.ts`). `playwright.config.ts`
runs everything against WebKit only — Tauri's macOS window is a
WKWebView, so WebKit is the closest available engine to what users
actually run; Chromium/Firefox aren't installed for this project. The
config's `webServer` starts `npm run dev -- --port 1430` automatically.
Run with `npm run test:e2e`. See docs/TESTING_STRATEGY.md "Browser-Level
Test Strategy" for the full split between this suite and Vitest.

## Slash-Menu Command Groups and Language Policy

`getNexaNoteSlashMenuItems` (`src/lib/slashMenuItems.ts`) wraps
BlockNote's own `getDefaultReactSlashMenuItems` (which already only
enumerates blocks present in `nexaNoteBlockSchema`) and:

1. Regroups items into a small set of categories — **Basic** (paragraph,
   headings 1–3, bullet/numbered/check list), **Structure** (quote,
   toggle list, divider, table — table added Phase D.3), **Technical**
   (code block), plus **Media**/**Files** for image/PDF/generic-file —
   instead of BlockNote's finer-grained default groups.
2. Drops the default "emoji" item (opens a `:`-triggered picker menu
   NexaNote has no configuration for — would be a visible command that
   does nothing useful) and drops heading levels 4–6 / "toggle heading"
   variants (not in the supported-blocks list).
3. Adds "todo" as an extra search alias for the checklist item, on top
   of BlockNote's own dictionary aliases (which already cover most of
   the requested search terms — e.g. typing "heading" already matches
   via substring-of-title, no extra alias needed there).

**Language policy**: English. The rest of NexaNote's UI is entirely
English (verified — no Turkish strings exist anywhere in `src/`), so the
slash menu uses English labels/groups rather than creating a
half-translated interface. If NexaNote is localized in a future phase,
the slash menu should be localized together with everything else, not
ahead of it.

## Deferred Blocks

- **Callout** — attempted twice, reverted both times. The Phase 2B
  attempt (`createReactBlockSpec`, `content: "inline"`) found a real,
  reproducible defect: inserting an empty callout and typing immediately
  afterward placed the typed text in a new, separate block instead of
  inside the callout — not a cosmetic issue, a content-correctness bug.
  Root-caused partway then (an empty content-editable region with no
  rendered height couldn't receive a visible text cursor; a `min-height`
  fixed the visibility but not the underlying behavior) but not resolved,
  so it was reverted. The **Phase D.3 re-attempt** built a fresh
  implementation specifically designed to avoid that suspected cause (a
  never-empty icon wrapper guaranteeing non-zero row height, a single
  unconditionally-rendered content div) — and **the exact same defect
  reproduced anyway**, this time caught by a dedicated real-browser
  regression test and traced further: the typed text lands as a new
  **nested child block** under the callout, and the actual mechanism
  implicates BlockNote's `insertOrUpdateBlockForSlashMenu` cursor-position
  handling for custom `content: "inline"` React blocks specifically (not
  a CSS/layout issue in either revert) — see
  docs/EDITOR_FEATURE_AUDIT.md "Callout" for the full DOM-level evidence
  and a concrete next-attempt strategy (avoid the slash-menu insertion
  path; try a toolbar/context-menu action with an explicit
  `setTextCursorPosition` call instead). All code from the D.3 attempt
  was fully reverted — no dead/half-wired callout code remains.
- **Math/equation block** — not attempted. Would need either a rendering
  library (KaTeX-class dependency, requiring a fresh license/dependency
  review) or a plain-text-only representation with no visual rendering
  benefit over a code block; deferred to a future phase where the
  tradeoff can get its own dedicated evaluation.
- ~~Simple table~~ — **added Phase D.3**, see
  docs/EDITOR_FEATURE_AUDIT.md "Table" for what shipped and why it turned
  out lower-risk than originally estimated (BlockNote's own official
  block, with row/column add/delete and header-toggle UI included for
  free via `TableHandlesController`).

Priority order requested was Callout, Toggle, Math, Table — Toggle
shipped (official BlockNote block, no defect found); Callout was
attempted and reverted; Math and Table were not attempted, per budget.

## Block Side Menu and Drag-Handle Actions

`NexaNoteDragHandleMenu` (`src/components/editor/NexaNoteDragHandleMenu.tsx`)
replaces BlockNote's default drag-handle menu (which only offers Delete
and block colors) with four actions, wired via `SideMenuController`'s
`sideMenu` override in `BlockNoteEditor.tsx`:

- **Move up / Move down** — `editor.moveBlocksUp`/`moveBlocksDown`,
  BlockNote's own public API, not reimplemented.
- **Duplicate** — `editor.insertBlocks([{ type, props, content }], block,
  "after")`, copying the block's own type/props/content.
- **Delete** — BlockNote's own `RemoveBlockItem`, reused as-is.

All four only render once the side menu has an actual target block (same
guard pattern as BlockNote's own `RemoveBlockItem`), and all four call
synchronous, always-defined editor methods — no action can silently fail.
Drag-to-reorder itself (the handle's native drag behavior) is unmodified
BlockNote/ProseMirror behavior, not custom code.

There is currently no dedicated *keyboard* shortcut for move up/down
beyond opening the side menu (mouse or, per BlockNote's own menu
accessibility, keyboard-navigable once the menu is open) — a documented
gap, not a regression from any prior phase.

## Formatting and Link Toolbars

Initially no customization was needed: BlockNote's default formatting
toolbar (`@blocknote/shadcn`'s stock `BlockNoteView`) already only
exposed Bold/Italic/Underline/Strike/Code, text/background color, text
alignment (Left/Center/Right), a block-type select scoped to
`nexaNoteBlockSchema`, and a link button — verified via
`e2e/toolbar.spec.ts`, which asserts the toolbar never contains
"AI"/"Comment"/"Share"/"Export"/"Upload"/"Collaborat[ion]" text,
confirms Bold updates the document and persists, and confirms the
toolbar hides once the selection clears. No AI/export/upload/
collaboration control exists in the installed open-source packages in
the first place (those require separate commercial/XL packages, never
installed).

A later session added exactly one customization:
`src/components/editor/NexaNoteFormattingToolbar.tsx` renders
BlockNote's own default toolbar item list
(`getFormattingToolbarItems()`) and splices in a fourth
`TextAlignButton` (Justify) that BlockNote's default list omits —
wired via `formattingToolbar={false}` on `BlockNoteView` plus a
`FormattingToolbarController` render-prop override, the same pattern
already used for the side menu. See
[EDITOR_TEXT_ALIGNMENT.md](EDITOR_TEXT_ALIGNMENT.md) for the full
alignment feature.

**Link safety** (`sanitizeBlocks` in `src/lib/pageContentCodec.ts`,
invoked unconditionally inside `serializeBlocks`): every link's `href` is
checked against an allow-list (`http:`, `https:`, `mailto:`) using the
URL parser's own resolved `protocol` — not a hand-rolled string check.
Any link with a rejected or unparseable scheme (`javascript:`, `data:`,
`file:`, etc.) has its link wrapper stripped at save time; its visible
text is preserved as plain text, never silently dropped. This runs
regardless of *how* the link was created (toolbar, paste, slash menu, or
a hypothetical future import path), because it's enforced at the
persistence boundary, not in any one UI entry point. No link is ever
auto-opened while editing; opening a link (not implemented as a click
handler in Phase 2B — links render as plain anchors within the
contenteditable, matching BlockNote's own default behavior) would go
through the existing Tauri opener plugin if wired up in a future phase,
never a raw `window.open`. No remote link-preview requests are made.

## Code Block Language Policy

`createCodeBlockSpec({ defaultLanguage: "text", supportedLanguages:
CODE_BLOCK_LANGUAGES })` (`src/lib/blockNoteSchema.ts`) replaces the
plain `defaultBlockSpecs.codeBlock` used in Phase 2A. `CODE_BLOCK_LANGUAGES`
is a small, hardcoded, local list (~20 common languages plus "Plain
Text") — no dependency, no network fetch. Selecting a language only sets
`props.language` (plain metadata stored alongside the code text in
`content_json`), which the generic codec/plain-text-extraction code
already handled without any block-specific change (code text was already
included in `extractPlainText` via the generic inline-content walk).

**No syntax highlighting.** BlockNote's codeBlock highlighting
(`lazyShikiPlugin`, using Shiki) is entirely opt-in via a
`createHighlighter` option — verified by reading
`node_modules/@blocknote/core/src/blocks/Code/shiki.ts`: without that
option, the highlighter plugin no-ops and fetches nothing. NexaNote does
not provide `createHighlighter`, so no highlighter, grammar, or theme
asset is ever downloaded — confirmed empirically via a Playwright network
listener during a code-block-insertion test (zero external requests).
This matches the task's explicit "a plain code block with language
metadata is acceptable" guidance and avoids a heavy new dependency.

**Aside**: while investigating the code block, the default `image`/
`video`/`audio`/`file` block implementations in `@blocknote/core` were
found to upload to a public third-party service
(`https://tmpfiles.org/api/v1/upload`) by default when no custom
`uploadFile` handler is configured. NexaNote's schema excludes all four
block types entirely, so this path is never reachable — noted here as
reinforcement for why that exclusion matters, not as something that
needed a new fix.

## Tab/Shift+Tab Indentation

See [EDITOR_KEYBOARD_BEHAVIOR.md](EDITOR_KEYBOARD_BEHAVIOR.md) for the
full per-block-type table. In short: paragraph/heading/list nesting,
table cell navigation, and the toolbar's Increase/Decrease indent
buttons are all `@blocknote/core`/`@blocknote/react`'s own built-in
behavior, verified rather than reimplemented. The one real gap —
`codeBlock`'s built-in Tab handler only inserts a fixed 2 spaces and
has no Shift-Tab outdent at all — is filled by
`src/lib/editor/codeBlockIndentExtension.ts` (real 4-space,
selection-aware indent/outdent), built on the pure, independently
unit-tested offset math in `src/lib/editor/codeBlockIndent.ts`. A
deliberately lower-risk approach than direct ProseMirror position
patching, given the "callout blocker" precedent in "Deferred Blocks"
above.

## Undo/Redo

BlockNote's built-in history (Tiptap/ProseMirror's own undo stack) is
unmodified — Cmd+Z/Cmd+Shift+Z work out of the box. Verified via
`e2e/blockInteractions.spec.ts`: undo reverts a document to its prior
state, redo restores it, and — since history is entirely in-memory,
scoped to one ProseMirror editor instance, and each page gets a fresh
editor instance per docs/EDITOR_ARCHITECTURE.md "Editor Lifecycle" —
history is inherently page-local; switching pages cannot undo another
page's content because there is no shared history stack to begin with.
The autosave controller's existing concurrency guarantees (see "Save
Concurrency and Atomicity" above) already cover undo/redo without any
special-casing: an undo is just another `onChange`, subject to the same
single-in-flight-save rule, so a stale save can never overwrite the
post-undo/redo document state — verified by
`e2e/blockInteractions.spec.ts`'s "undo/redo eventually persists the
final document via autosave" test.

## Focus Management

No changes were needed beyond what Phase 2A already established: clicking
the page body focuses the editor (native contenteditable behavior), the
slash/formatting/side menus all set `focusManagerProps: { disabled: true
}` in their BlockNote configuration (verified by reading
`SuggestionMenuController.tsx`/`SideMenuController.tsx` — this is
BlockNote's own upstream default, not something NexaNote configured),
meaning DOM focus deliberately never leaves the editor while these
popovers are open, which is what keeps arrow-key/Enter/Escape routing to
the editor's own keydown handlers correctly. No `autoFocus`-on-every-
render code was added anywhere. Page rename (`EditablePageTitle`) and the
body editor are separate DOM regions with no shared focus state,
confirmed unchanged from Phase 2A.

## Scrolling, Overlays, and Portals

BlockNoteEditor's outer container remains the single scroll boundary
(`overflow-y-auto`, unchanged from Phase 2A). All floating menus (slash
menu, formatting toolbar, side menu, link toolbar) use BlockNote's own
`floating-ui`-based positioning (`autoPlacement`/`shift`/`size` middleware
— unmodified, upstream defaults), which already keeps them within the
viewport and repositions on scroll; no portal-target override was needed
since `@blocknote/shadcn`'s default portal (mounted inside `bn-container`)
was never observed to clip any menu in either the harness or the real
three-column shell. Long code lines wrap via `pre`'s own `overflow-x:
auto` (BlockNote's own default codeBlock CSS, unmodified) rather than
widening the page.

## Editor Visual Refinement

`src/App.css` gained a "Phase 2B: editor visual refinement" section
(restrained, using only the existing design-token system — no new color
palette beyond what tokens already existed, no gradients, no
glassmorphism): tightened paragraph/heading/list spacing, an accent-
colored checkbox (`accent-color`), quote styling using
`--token-muted-foreground`/`--token-border`, code-block corner radius,
divider spacing, an accent-tinted text-selection color, a subtle
box-shadow on the toolbar/side-menu (kept within the visible editor
area), and a `prefers-reduced-motion` override that disables the
suggestion menu's open/close animation for users who've requested
reduced motion.

## Page Width Mode

**Updated in Phase D.2** — see docs/WORKSPACE_PREFERENCES.md "Page
width" for the current design. `PageWidthToggle`
(`src/components/editor/PageWidthToggle.tsx`) now renders four labeled,
`aria-pressed`-correct buttons (Narrow/Normal/Wide/Full) reading and
writing a single **global, persisted** `pageWidth` preference in
`src/settings/workspacePreferencesStore.ts`, applied as an inline
`maxWidth` style on `BlockNoteEditor`'s content container. The original
Phase 2B design below (per-page, session-only, two states) was
superseded — a per-page override never had a real use case distinct from
"the last width I picked."

<details>
<summary>Original Phase 2B design (superseded)</summary>

`useUiStore` (`src/state/uiStore.ts`) gained `pageWidthModes: Map<pageId,
"normal" | "full">` and `setPageWidthMode`. `PageWidthToggle` rendered two
labeled, `aria-pressed`-correct buttons next to the save-status
indicator; `BlockNoteEditor` read the current page's mode and swapped the
content container between `max-w-3xl` (normal) and `max-w-none px-8`
(full). Deliberately not persisted — in-memory, per-session state only.

</details>

## Accessibility (Phase 2B additions)

- Slash-menu selection is both visually distinct (see the keyboard-bug
  fix above) and semantically identifiable via BlockNote's own
  `aria-selected`/`role="option"`/`aria-activedescendant` wiring
  (unmodified upstream behavior — Phase 2B fixed the missing CSS, not
  the ARIA attributes, which were already correct).
- `PageWidthToggle`'s buttons have explicit `aria-label`s and
  `aria-pressed` state, plus a `role="group"`/`aria-label="Page width"`
  wrapper.
- Formatting toolbar buttons already carry accessible labels (BlockNote's
  own default components) — verified via `toolbar.getByLabel(/bold/i)`
  succeeding in `e2e/toolbar.spec.ts`.
- `prefers-reduced-motion` is respected for the one place Phase 2B
  touches animation (the suggestion menu's open/close transition).
- **Known gap, not fixed this phase**: BlockNote's own default toggle
  block's expand/collapse `<button>` does not carry an `aria-expanded`
  attribute (it communicates state only via a `data-show-children`
  attribute on a sibling wrapper element) — this is upstream BlockNote
  behavior in the installed version, not something NexaNote's code
  controls without forking the block; noted honestly rather than silently
  left unmentioned.

## Autosave Safety — Phase 2B Verification

All new interactions were verified to go through the *existing*,
unmodified autosave controller (`src/lib/autosaveController.ts`) — no
autosave code was changed in Phase 2B. Covered by
`e2e/blockInteractions.spec.ts`: moving a block, duplicating a block,
deleting a block, toggling a checklist, expanding/collapsing a toggle
block, formatting text (bold), and undo/redo all eventually reach a
`role="status"` text of "Saved"; opening and closing menus without
changing content does not (verified implicitly — the dedup-by-serialized-
content rule in the autosave controller, unchanged from Phase 2A, already
covers this and is covered by that controller's own existing unit tests).

## Current-Page Find and Replace

`Cmd/Ctrl+F` opens a find/replace panel scoped to the active page's
editor — a `prosemirrorPlugins` extension (`findReplaceExtension`)
alongside `codeBlockIndentExtension` in the editor's `extensions`
array, driving runtime-only ProseMirror decorations for match
highlighting. Full design (Turkish-locale case folding, Unicode word
boundaries, document-position mapping, mark-preserving replace via
`tr.insertText`) is documented in `docs/FIND_AND_REPLACE.md`.

## Table of Contents

A collapsible panel deriving a flat, ordered list of H1-H3 headings
from the live document on every change — never stored, never
affecting autosave/versions/recovery. Toggled by a `showTableOfContents`
workspace preference; hidden during Focus Mode (nonessential
navigation chrome, same treatment as the sidebar); fully functional
during Reading Mode. Full design: `docs/TABLE_OF_CONTENTS.md`.

## Page Metrics

Word/character/reading-time and attachment/audio/whiteboard counts,
derived from the live document alongside the table of contents (same
`onChange`-driven recompute pattern, same "never stored" rule).
Word counting uses `Intl.Segmenter` (Turkish locale, correct for both
Turkish and English text) with a tested whitespace-split fallback. See
`docs/PAGE_METRICS.md`.

## Known Limitations (Phase 2B)

- Callout, math, and simple-table blocks are deferred — see "Deferred
  Blocks" above.
- No dedicated keyboard shortcut for block move up/down beyond the side
  menu.
- BlockNote's own toggle block lacks `aria-expanded` on its
  expand/collapse button (upstream limitation, not fixed this phase).
- Page width mode is session-only, not persisted.
- Native Tauri WKWebView keystroke verification for the slash-menu fix
  was attempted but inconclusive in this sandboxed environment (no Screen
  Recording permission, and AppleScript-driven keystroke delivery into
  the WKWebView could not be confirmed reliable) — the WebKit Playwright
  suite is the verified evidence for the fix; see the Phase 2B final
  report's "Manual Runtime Verification" section for the full account.
