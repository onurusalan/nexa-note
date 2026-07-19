# NexaNote Session Handoff

This file tracks cross-session state for autonomous continuation. It must
never contain secrets, database contents, page text, attachment paths, or
other user content — only repository/process state.

## Current status (2026-07-19, whiteboard product flow completion session)

- **Branch:** `main` (no remote configured — local-only repository)
- **Working tree:** clean immediately after each commit below
- **Starting HEAD this session:** `03377c3` ("Update session handoff
  after the whiteboard core slice") — verified via real `git log`
  before any change, per this session's own explicit instruction.
- **HEAD after this session:** `12d51a4` ("Add 5 built-in whiteboard
  templates")
- **Commits from before this session (context):** everything through
  `53a87a8` ("Add NexaNote offline whiteboards (core)") and
  `03377c3` — see `git log` for the full list; summarized in this
  file's prior revision (recoverable via `git log -p -- docs/SESSION_HANDOFF.md`
  if ever needed).
- **Commits from this session** (8, one per priority slice, in order):
  1. `a12eb07` "Add whiteboard Trash tab with restore and permanent delete"
  2. `fa64fa8` "Connect whiteboard canvas theme to NexaNote's theme store"
  3. `f1df9b1` "Add offline whiteboard export and import"
  4. `7676b50` "Add page-link support to whiteboards"
  5. `0df7587` "Add attachment-backed local images to whiteboards"
  6. `4845c82` "Add embedded whiteboard block to normal pages"
  7. `89b6dd7` "Add local thumbnails for the whiteboard home screen"
  8. `12d51a4` "Add 5 built-in whiteboard templates"

This session started by re-verifying repo state from scratch: confirmed
HEAD, clean tree, no remote, no concurrent process, and read
`docs/SESSION_HANDOFF.md` before any code change, per the directive's
own explicit instruction. Baseline gates before this session's first
change: 101 Rust, 613 Vitest (post-slice-4 baseline; see below), 95
Playwright.

## Slice 1 — Whiteboard Trash UI (commit `a12eb07`)

`WhiteboardRepository` already had `listTrashedWhiteboards`/
`restoreFromTrash`/`deletePermanently` from the core slice — this only
added the UI: a `Boards`/`Trash` tab pair on `WhiteboardsHomeView`
(`role="tablist"`/`"tab"`/`"tabpanel"`), a `TrashedWhiteboardCard` with
Restore and Delete-permanently (behind a real `ConfirmationDialog`,
`role="alertdialog"`), and empty-state handling for both tabs.

- **Tests**: Playwright coverage for the empty state, listing a
  trashed whiteboard, restore, and permanent delete requiring
  confirmation.
- **Gates**: typecheck/lint/fmt/clippy clean; full suite green.

## Slice 2 — Theme integration (commit `fa64fa8`)

`WhiteboardEditorView` reads `useThemeStore((s) => s.resolved)` — the
same value every other themed surface in the app already uses — and
passes it straight through as `<Excalidraw theme={...}>`. No second
theme source of truth: nothing here reads `localStorage` or
`matchMedia` independently.

- **Tests**: a Playwright test toggling the app's theme in Settings
  while a whiteboard editor is open, asserting the canvas follows live
  without a reload.

## Slice 3 — Export/import (commit `f1df9b1`)

`src/lib/whiteboard/whiteboardExportImport.ts`: export as `.excalidraw`
JSON (`serializeAsJSON(..., "local")`), PNG and SVG (`exportToBlob`/
`exportToSvg`), all via a `Blob` + `<a download>` object-URL pattern —
no Tauri `dialog`/`fs` capability added. Import via `loadFromBlob`
(Excalidraw's own schema validation/normalization), with typed
`too_large`/`invalid`/`success` results.

- **Real bug found and fixed**: `WhiteboardEditorView.tsx` (eagerly
  imported by `AppRoutes.tsx`) initially imported this module and
  `CaptureUpdateAction` statically, defeating `WhiteboardCanvas`'s
  `React.lazy()` guarantee and breaking Vitest (`roughjs/bin/rough`
  resolution error, since Node/Vitest's ESM resolution is stricter than
  a real browser's). Fixed by converting to dynamic
  `await import(...)` inside the handler functions.
- **Tests**: 3 Playwright tests reading back real downloaded file
  content (`.excalidraw`, PNG, SVG) and real import (valid + corrupt
  file).

## Slice 4 — Page links (commit `7676b50`)

An element can link to an existing NexaNote page via
`nexanote://page/<uuid>` stored on the element's own `.link` field
(`src/lib/whiteboard/pageLink.ts`), selected through
`PageLinkPickerDialog` (titles only, never raw UUIDs). `onLinkOpen`
always calls `event.preventDefault()`; only a recognized internal link
navigates (`flush()` first, then `navigate`) — any external URL or
unsafe scheme (`javascript:`, `file:`) is never auto-opened.

- **Real bug found and fixed**: reading
  `ExcalidrawImperativeAPI.getAppState().selectedElementIds` fresh at
  the moment an external (non-canvas) toolbar button is clicked
  reliably returned an empty object, even with an element visibly
  selected — clicking outside Excalidraw's own DOM appears to clear its
  internal selection before the external handler runs. Fixed by
  tracking selection reactively via the existing `onChange` callback
  into a ref, read from the ref instead of querying the API fresh.
- **Also found**: a Playwright bounding-box staleness bug (capturing
  `canvas.boundingBox()` after a layout-shifting alert appears computes
  stale coordinates for the next mouse action) — fixed by capturing the
  box once, before any layout-shifting interaction.
- **Tests**: `src/lib/whiteboard/__tests__/pageLink.test.ts` (5 unit
  tests, deliberately its own dependency-free module so a plain Vitest
  test never pulls in Excalidraw's runtime), 1 Playwright test.

## Slice 5 — Attachment-backed local images (commit `0df7587`)

Excalidraw's own `serializeAsJSON(..., "database")` strips `files`
entirely by design — a pasted/dropped image would previously vanish on
reload. Migration `0008_whiteboard_files` adds a small
`whiteboard_files` table: `(whiteboard_id, file_id) -> relative_path`
(plus mime/size/hash/dimensions). `persistWhiteboardImageFile` invokes
the same Rust `import_attachment_from_bytes` command every other
attachment uses (shared hashing/validation/dedup), bypassing
`attachmentService.ts` since that module requires a `pageId`.
`loadWhiteboardFiles` resolves stored files back into
`initialData.files` via `resolveAttachmentDisplayUrl` (the same
`convertFileSrc` mechanism `ImageBlock.tsx` uses).

- **Deliberately not done**: widening the existing page-owned
  `attachments` table to also accept a whiteboard owner — a
  dedicated small additive table was judged lower-risk than loosening
  an already-shipped, heavily-tested table's constraints.
- **Tests**: 7 new migration tests, repository save/list/upsert/cascade
  tests, 1 Playwright test (real clipboard-pasted image surviving a
  full editor unmount/remount).

## Slice 6 — Embedded whiteboard block (commit `4845c82`)

A new `whiteboardNote` block (`content: "none"`, slash menu:
"Whiteboard") stores only a `whiteboardId` prop — never renders
Excalidraw inline. Before attachment: **Create new whiteboard** /
**Choose existing…** (`WhiteboardPickerDialog`, titles only). After:
a lightweight static preview card opening the real, already-lazy
full editor on click, plus **Change whiteboard**.
`WhiteboardRepository.linkPageWhiteboard` records the link in
`page_whiteboards` (migration 0007) as a reverse index only — the
block's own prop drives rendering.

- **Tests**: `e2e/whiteboardBlock.spec.ts` (2 Playwright tests): slash
  menu insert → create → open real editor; a second block on the same
  page choosing the first block's whiteboard instead of duplicating.

## Slice 7 — Thumbnails (commit `89b6dd7`)

Migration `0009_whiteboard_thumbnails` adds a nullable
`thumbnail_data_url TEXT` column (plain `ADD COLUMN`, no rebuild).
`src/lib/whiteboard/whiteboardThumbnail.ts` renders a small PNG via
Excalidraw's own `exportToBlob` (`maxWidthOrHeight: 320`), read back as
a data URL via `FileReader`. Generation is awaited before the explicit
"Back to Whiteboards" navigation (guaranteeing the home screen's next
fetch sees it fresh) with a best-effort fallback on unmount for other
exit paths. Replaces the fixed icon on home-screen cards (Boards and
Trash) and the embedded block's preview.

- **Real, reproducible Playwright finding**: a force-clicked tool-select
  immediately after a freshly-mounted whiteboard canvas can silently
  fail to register the following mouse-drag as a real element —
  `getSceneElements()` comes back empty even though the "Saved"
  indicator still appears (an unrelated `appState` change is enough to
  trigger a save). Traced empirically (not theoretically) across
  several isolated repro attempts; a real, non-forced click anywhere in
  the toolbar first reliably avoids it. Documented in
  `docs/WHITEBOARD_ARCHITECTURE.md` "Thumbnails" so future tests reuse
  the same warm-up pattern instead of rediscovering it.
- **Tests**: 3 new migration tests, repository store/retrieve/
  not-found/`updated_at`-unchanged tests, 2 Playwright tests (real PNG
  data URL after drawing + navigating away; fixed icon preserved for an
  untouched whiteboard).

## Slice 8 — Built-in templates (commit `12d51a4`)

`src/lib/whiteboard/templates.ts`: exactly 5 curated templates (Kanban
Board, SWOT Analysis, Retrospective, Mind Map, Flowchart Starter) —
deliberately not a rushed 20-item gallery, per the directive's explicit
instruction. Each is a real pre-arranged layout (columns/quadrants/
connected shapes with labels), built as plain data with no
`@excalidraw/excalidraw` dependency at all — Excalidraw's own
`restore()` (already called internally whenever any scene loads) fills
in every element property not specified. Picking one creates an
ordinary new whiteboard (`is_template = 0`) via the existing
`createWhiteboard(title, sceneJson)`, not a reference to a template
row — `is_template`/`template_category` remain reserved for a possible
future "save my own board as a template" feature.

- **Tests**: `src/lib/whiteboard/__tests__/templates.test.ts` (5 tests
  — count between 4–6, unique ids, valid sceneJson with >1 element,
  unique element ids, positive dimensions), 2 repository round-trip
  tests, 1 Playwright test (picker lists 4–6 items, selecting one opens
  the real editor).

## Final validation gate (run after all 8 slices)

- `npx vitest run`: **58 test files, 640 tests, all passing.**
- `npx playwright test`: **101 tests, all passing.**
- `npm run lint`: clean.
- `npx tsc --noEmit`: clean.
- `cargo fmt --check`: clean.
- `cargo clippy --all-targets --all-features -- -D warnings`: clean.
- `cargo test` (from `src-tauri/`): **101 passing** (no Rust file was
  touched this session — every whiteboard feature this session added
  is pure TypeScript/React plus the existing, unmodified
  `import_attachment_from_bytes` Rust command).
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: succeeded (real `.app`/`.dmg`
  produced) — run because this session added two new migrations
  (`0008`, `0009`), matching this project's own established policy of
  requiring a real Tauri build whenever the schema changes.

## Explicitly NOT started this session

- **User-saved templates** (turning one of your own whiteboards into a
  reusable template, as opposed to the 5 static built-in ones) —
  `whiteboards.is_template`/`template_category` exist in the schema for
  this, unused so far.
- **Document Tools** (PDF merge/split/reorder/rotate/images↔PDF,
  DOC/DOCX→PDF, PDF→DOCX) — explicitly out of scope per this session's
  directive ("without starting Document Tools yet"). See the prior
  session's LibreOffice finding (`/Applications/LibreOffice.app` does
  not exist on this machine, `soffice` not on `PATH`) for how to
  sequence that work when it's picked up: PDF-only tools first, since
  DOC/DOCX conversion cannot be end-to-end tested in this environment.
- **Page export** (PDF/DOCX/Markdown/HTML/plain text/NexaNote JSON).
- **Editor productivity items** (Tab/indent, alignment, focus mode,
  find/replace, table of contents, page metrics) — independent of
  everything whiteboard-related; a reasonable smaller first move for a
  future session.

Do not re-attempt the custom callout block — see
`docs/EDITOR_ARCHITECTURE.md`/`docs/EDITOR_FEATURE_AUDIT.md` for the
documented, reproducible cursor-position regression that caused two
prior reverts.

## Safe resume command

```
cd /Users/macbook/Desktop/Projects/Nexa-Note
git status --short   # should be clean
git log -12 --oneline
npm run typecheck && npm run lint && cargo test && npm run test -- --run && npx playwright test
```

## Last verified Git state

- Toplevel: `/Users/macbook/Desktop/Projects/Nexa-Note` (confirmed via
  `git rev-parse --show-toplevel` before every write this session)
- No git remote configured — nothing has been or will be pushed
- No destructive git operations were used this session
- `src-tauri/target/` contains a real debug build + `.app`/`.dmg` from
  this session's `npm run tauri build -- --debug` verification run —
  gitignored, not staged, harmless to leave or delete
- No background/native process was left running by this session
- No new npm package, crate, or Tauri capability was added this
  session — every slice reused `@excalidraw/excalidraw` (already
  installed) and existing Tauri/attachment infrastructure
