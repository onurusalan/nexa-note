# NexaNote — Feature Roadmap

Each phase is independently testable and should leave the app in a working,
buildable state. No phase depends on a later phase's code, though later
phases build on earlier phases' schema and architecture.

## Phase 0 — Environment and Project Foundation

- **Goal**: A working, empty Tauri 2 + React + TypeScript + Vite shell that
  builds and runs.
- **Included**: project scaffold, naming/identifier, base `.gitignore`, git
  init, this documentation set.
- **Excluded**: everything feature-related.
- **Main files/modules**: `src-tauri/`, `src/`, `package.json`, `docs/`.
- **Database changes**: none.
- **Tests required**: `npm run build` and `npm run tauri build` succeed.
- **Completion criteria**: base app launches; documentation set exists.
- **Risks**: missing macOS system dependencies (Xcode CLT, Rust toolchain)
  blocking the build — see final report for this project's actual status.
- **Status**: this is what Step 1 (this document set) completes.

## Phase 1 — Application Shell and Page Hierarchy — **complete**

- **Goal**: Real SQLite-backed pages with unlimited nesting, navigation,
  Trash, favorites, and recents — no rich editor yet.
- **Included**: three-column layout, sidebar page tree, SQLite init +
  migrations, page repository, create/rename/delete/restore, favorites,
  recents, routing, loading/empty/error states, repository unit tests.
- **Excluded**: BlockNote editor, attachments, PDFs, databases, calendar,
  formulas, reminders, AI, cloud sync, auth.
- **Main files/modules**: `src-tauri/capabilities/`, `src/db/migrations/`,
  `src/repositories/pageRepository.ts`, `src/domain/page.ts`,
  `src/components/layout/`, `src/components/pageTree/`,
  `src/components/pageHeader/`, `src/components/trash/`, `src/app/`,
  `src/views/`.
- **Database changes**: `pages`, `favorites`, `recent_pages`,
  `schema_migrations` (from [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md));
  `page_contents` created but holds only a placeholder/empty document.
  `application_settings` remains deferred (no consumer exists yet).
- **Tests required**: repository unit tests (CRUD, nesting, cascade,
  trash/restore), migration tests.
- **Completion criteria**: see [PHASE_1_PLAN.md](PHASE_1_PLAN.md) — all met.
- **Risks**: getting the migration runner and repository patterns right
  here sets the template for every later phase — worth over-investing in
  correctness now.
- **Actual delivery** (split across three sub-phases, all complete): 1A —
  persistence foundation (SQLite, migrations, repository, domain layer).
  1B — application shell, routing, page tree, root/nested page creation,
  read-only favorites/recents. 1C — rename, favorite/unfavorite, Trash
  (route + view + confirmation), restore, and the refresh/feedback
  infrastructure tying it together. 179 automated tests
  (72 persistence + 43 shell/navigation + 64 page-management).

## Phase 2A — Basic Block Editor — **complete**

- **Goal**: Replace the Phase 1 "block editor arrives later" placeholder
  with a real, locally-persisted BlockNote editor for basic block types.
- **Included**: BlockNote integration (schema-restricted to text-oriented
  blocks only), loading existing content, debounced autosave (600ms),
  save-status UI, plain-text extraction (storage only, no search UI yet),
  content validation/corrupt-content safety, `getPageContent`/
  `savePageContent` repository methods.
- **Explicitly excluded from Phase 2A** (deferred to later phases):
  attachments/PDF/image/video/audio/file blocks, databases-as-blocks,
  calendar, offline AI, `page_versions` version-history snapshots, global
  search UI/FTS5 indexing (only `plain_text` storage prep), page
  duplication/templates/custom icons/cover images, collaborative editing,
  comments, sharing, drag-and-drop page reordering, BlockNote XL/AI/
  commercial packages.
- **Main files/modules**: `src/components/editor/BlockNoteEditor.tsx`,
  `src/components/editor/SaveStatusIndicator.tsx`,
  `src/hooks/usePageContent.ts`, `src/hooks/usePageContentAutosave.ts`,
  `src/lib/autosaveController.ts`, `src/lib/pageContentCodec.ts`,
  `src/lib/blockNoteSchema.ts`, `src/domain/pageContent.ts`,
  `PageRepository.getPageContent`/`savePageContent`
  (`src/repositories/pageRepository.ts`).
- **Database changes**: `page_contents.content_json`/`plain_text` actively
  used; migration `0002_page_content_touch_trigger` added (trigger only,
  no new columns).
- **Tests**: repository content-operation tests, serialization/plain-text
  extraction tests, autosave controller tests, editor UI integration
  tests — see docs/TESTING_STRATEGY.md.
- **Completion criteria met**: typing in a page persists across app
  restart (verified via a real `tauri build` launch + SQLite inspection);
  content loads correctly for existing Phase 1 pages with no migration/
  reset needed.
- **Full detail**: docs/EDITOR_ARCHITECTURE.md.

## Phase 2B — Editor Polish and Interaction Quality — **complete**

- **Goal**: diagnose and fix the reported slash-menu keyboard defect, and
  bring the Phase 2A basic editor up to a keyboard-friendly, polished
  writing experience — without adding media/attachments.
- **Slash-menu keyboard bug**: root-caused to Tailwind v4 never scanning
  `node_modules` for utility classes, so `@blocknote/shadcn`'s
  `aria-selected` styling was never generated — the underlying selection
  state was always correct, only its visual representation was missing.
  Fixed via two `@source` directives in `src/App.css`. Full incident
  writeup: docs/EDITOR_ARCHITECTURE.md "Slash-Menu Keyboard Bug — Root
  Cause and Fix".
- **Included**: the keyboard-bug fix above; a permanent Playwright/WebKit
  browser test suite (`e2e/`, `npm run test:e2e`) for keyboard/CSS/overlay
  behavior jsdom cannot verify; curated slash-menu command groups
  (Basic/Structure/Technical) with extra search aliases; the official
  BlockNote `toggleListItem` block added to the schema; a custom block
  side menu (Move up/down, Duplicate, Delete — BlockNote's default only
  offers Delete); code block language selection (curated local list, no
  syntax highlighter, no network fetch); link-scheme sanitization
  (`http`/`https`/`mailto` allow-list, enforced at the persistence
  boundary); a session-only page-width toggle (normal/full, not
  persisted); editor visual refinement (spacing, selection color,
  reduced-motion support) using only the existing design tokens.
- **Explicitly excluded from Phase 2B** (deferred): attachments/PDF/
  image/video/audio/file blocks (never in scope for 2A or 2B), a callout
  block (attempted via BlockNote's custom-block API, then reverted after
  a reproducible cursor-placement defect was found — see
  docs/EDITOR_ARCHITECTURE.md "Deferred Blocks"), a math/equation block
  (not attempted — would need a new rendering dependency), a table block
  (not attempted — deferred to Phase 2C), `page_versions` history
  snapshots (still Phase 2C), databases-as-blocks (Phase 5+), BlockNote
  XL/AI/commercial packages.
- **Main files/modules**: `src/App.css` (Tailwind `@source` fix + visual
  refinement), `src/lib/slashMenuItems.ts`, `src/lib/blockNoteSchema.ts`
  (toggle + code-block languages), `src/components/editor/
  NexaNoteDragHandleMenu.tsx`, `src/components/editor/PageWidthToggle.tsx`,
  `src/lib/pageContentCodec.ts` (link sanitization), `e2e/**`,
  `playwright.config.ts`.
- **Database changes**: none (no new migration — Phase 2B added no new
  columns/tables).
- **Tests**: 15 Playwright/WebKit specs (`e2e/slashMenu.spec.ts`,
  `e2e/blockInteractions.spec.ts`, `e2e/toolbar.spec.ts`) plus Vitest
  additions for the toggle block (codec + repository) and link-scheme
  sanitization (codec).
- **Full detail**: docs/EDITOR_ARCHITECTURE.md (Phase 2B section).

## Phase 2C1 — Local Image Attachments — **complete**

- **Goal**: a secure, fully local attachment foundation and professional
  image-block support — insert via slash menu/file picker/drag-drop/
  clipboard paste, store permanently in the app data directory, display
  fully offline, resize/align/caption/replace, reveal in Finder, survive
  autosave/page-switch/restart, and recover safely from a missing file.
- **Included**: migration `0003_attachments`; a hash-sharded,
  deduplicating local storage tree (`src-tauri/src/attachments.rs`, no
  new Tauri filesystem/dialog capability — see
  [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) "Filesystem
  Access Model"); a stable `nexanote://attachment/<uuid>` reference
  format, never a resolvable path, in page content; runtime-only asset-
  protocol URL resolution (never persisted); a custom local image
  BlockNote block with missing-file/replace/reveal-in-Finder handling
  BlockNote's own stock image block doesn't provide; a new Media slash-
  menu group; unified drag-and-drop/clipboard-paste/file-input import
  through one Rust command and one frontend service.
- **Explicitly excluded from Phase 2C1**: PDF import/viewing/text
  extraction, generic file blocks, Word/Excel documents, audio, video,
  remote image/URL insertion, remote embeds, image editing/cropping/
  filters, HEIC/SVG/TIFF/BMP/ICO support, attachment encryption/
  compression, thumbnail generation, automatic orphan cleanup, page
  version history.
- **Main files/modules**: `src-tauri/src/attachments.rs`,
  `src/db/migrations/0003_attachments.ts`, `src/domain/attachment.ts`,
  `src/lib/attachmentUri.ts`, `src/lib/attachmentResolver.ts`,
  `src/lib/attachments/attachmentService.ts`,
  `src/repositories/attachmentRepository.ts`,
  `src/lib/blocks/imageBlock.tsx`, `e2e/imageAttachments.spec.ts`.
- **Database changes**: new `attachments` table (migration 0003) — see
  [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Verified to apply cleanly to
  the real, pre-existing user database via an actual `tauri build`
  launch.
- **Tests**: 14 Rust unit tests (`cargo test`, real image encode/decode
  against a real temp filesystem), 55 new Vitest tests (URI, repository,
  codec, `ImageBlock` component), 9 new Playwright/WebKit tests (using a
  logic-equivalent `window.__TAURI_INTERNALS__` simulation, not a
  rubber-stamp mock — see [TESTING_STRATEGY.md](TESTING_STRATEGY.md)).
- **Full detail**: [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md).

## Phase A — Transactional Persistence Hardening — **complete**

- **Goal**: close a structural (not merely observed-and-patched) gap in
  `@tauri-apps/plugin-sql`'s pooled-connection model for multi-statement
  atomic writes.
- **Included**: a dedicated Rust `rusqlite` connection
  (`src-tauri/src/db.rs`) for the two page mutations that write more
  than one row atomically (`createPage`, `restorePage`), holding a
  `Mutex<Connection>` for the entire transaction inside one Tauri command
  invocation — no IPC round-trip between `BEGIN`/`COMMIT`; a real
  8-thread concurrency test proving the guarantee; `AtomicPageOperations`,
  a narrow TS interface with a production (Tauri) and fallback (driver-
  based, default for every existing test) implementation.
- **Explicitly excluded**: every other repository write (single-statement,
  already atomic on whichever connection it lands on) — not touched, not
  moved.
- **Main files/modules**: `src-tauri/src/db.rs`,
  `src/db/atomicPageOperations.ts`, `src/repositories/pageRepository.ts`.
- **Database changes**: none (no new migration — pure execution-path
  hardening, same schema).
- **Tests**: 26 Rust tests (`db.rs`), 16 new Vitest tests.
- **Full detail**: [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md).

## Phase B — Local Files and PDF Viewer — **complete**

- **Goal**: secure generic local file attachments (PDF, plain text/
  markdown/CSV/JSON, ZIP/DOCX/XLSX/PPTX) and a fully offline embedded PDF
  viewer, generalizing rather than replacing the Phase 2C1 image
  foundation.
- **Included**: migration `0004_generalize_attachments` (adds `kind`/
  `page_count`, makes `width`/`height` nullable, preserves every existing
  image row exactly); Rust-side PDF signature validation and generic-file
  content/ZIP-entry validation with dangerous-binary rejection; a
  lazily-loaded, locally-worker-bundled PDF.js integration (page
  navigation, zoom, fit width/page, rotation, lazy thumbnail sidebar,
  local text search, real password-prompt handling, card/embedded display
  modes); a generic file card block (open/reveal/replace/remove, no
  content preview claimed); a generalized, UUID-only
  `reveal_attachment_in_finder` plus a new `open_attachment_external`
  command; ordered multi-file drag-and-drop across all three attachment
  kinds.
- **Explicitly excluded from Phase B**: audio, video, remote media/URLs,
  web embeds, camera capture, OCR, PDF annotation/form-filling/signing/
  editing/page-deletion/rearrangement/merging/compression, cloud sync,
  AI, global workspace search, page version history, backup/restore,
  mentions/backlinks, database tables, authentication, collaboration,
  attachment encryption.
- **Known limitations**: no real encrypted-PDF fixture (password
  UI/logic implemented but not end-to-end tested against a genuine
  encrypted document); no visual on-canvas search-match highlighting
  (page/snippet-level navigation only); no PDF/generic-file clipboard
  paste (image paste only); `page_count` reserved but never populated;
  no `ResizeObserver`-driven refit. See
  [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Known Limitations" for the
  full list and rationale for each.
- **Main files/modules**: `src-tauri/src/attachments.rs` (generalized),
  `src/db/migrations/0004_generalize_attachments.ts`,
  `src/lib/pdf/**`, `src/lib/blocks/pdfBlock.tsx`,
  `src/lib/blocks/genericFileBlock.tsx`, `e2e/fileAttachments.spec.ts`.
- **Database changes**: `attachments` table generalized (migration 0004)
  — see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Verified against the
  real, pre-existing user database (14 pages, 1 real image attachment)
  via an actual `tauri build` launch — every existing column preserved
  exactly.
- **Tests**: 49 Rust tests total (23 new), 12 new migration tests, 39 new
  Vitest tests, 26 new Playwright/WebKit tests (real `pdfjs-dist`
  execution against real generated-and-verified PDF fixtures).
- **Full detail**: [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md).

## Phase C — Version History, Crash Recovery, and Backups — **complete (backup restore deferred)**

- **Goal**: local page version history, crash/interrupted-session recovery,
  and verified local backups, without weakening the existing persistence/
  attachment/transaction/security architecture.
- **Included**: migration `0005_page_versions` (adds `page_versions`,
  `page_recovery_drafts`, `backup_records` — purely additive); automatic
  (deduped, 5-minute-cooldown) and manual page version snapshots with a
  guarded restore flow and an automatic `before_restore` undo-safety
  snapshot; a fast-debounced (1500ms) recovery draft per page, detected on
  load and restorable/discardable via a non-blocking banner; manual,
  on-demand `.nexabackup` archive creation via SQLite's own online backup
  API (a consistent snapshot, not a naive file copy) plus every referenced
  attachment file; re-runnable structural/integrity backup verification
  (hash comparison, `PRAGMA integrity_check`, archive-entry traversal/
  symlink rejection); a Backups view (list/create/verify/reveal/delete).
- **Explicitly excluded from Phase C**: backup restore (see "Known
  limitations"), automatic/scheduled backups, backup retention policy,
  dark mode, global workspace search, page mentions/backlinks, database
  tables, AI, cloud sync, collaboration, authentication, audio/video, OCR,
  attachment/backup encryption.
- **Known limitations**: **backup restore is not implemented** — creation
  and verification are the complete, safe subset shipped; safely swapping
  the live database/attachment tree under a running application needed
  more design/validation time than this phase had, and was deliberately
  not shipped unsafely or partially-tested. No `restore_backup` command, no
  `BackupRepository.restoreBackup` method, no restore button anywhere.
  `page_contents.plain_text` is not recomputed on restore (a future-only,
  currently-unused column). Version preview is plain-text, not a rich
  block-tree renderer. See
  [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) and
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) "Known Limitations" for
  the full list and rationale.
- **Main files/modules**: `src-tauri/src/db.rs` (versioning/recovery
  commands), `src-tauri/src/backup.rs` (new), `src/db/versionRecoveryOperations.ts`,
  `src/repositories/{versionRepository,recoveryRepository,backupRepository}.ts`,
  `src/hooks/{useVersionHistory,useRecoveryDetection,useRecoveryDraftAutosave,useBackups}.ts`,
  `src/components/versionHistory/**`, `src/components/recovery/**`,
  `src/views/BackupsView.tsx`, `e2e/versionHistoryAndBackups.spec.ts`.
- **Database changes**: three new tables (migration 0005) — see
  [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). No existing table modified.
- **Tests**: 72 Rust tests total (13 new), 13 new migration tests, 54 new
  Vitest tests, 15 new Playwright/WebKit tests.
- **Full detail**: [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md),
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).

## Phase D — Theme, Workspace Polish, and Essential Editor Blocks — **D.1/D.2 complete, D.3 partially complete, D.4 not started**

- **Goal**: make NexaNote feel like a mature desktop application — theming,
  device-local workspace preferences, and (not yet started) a completed
  editor block set, page metadata/navigation polish, and shortcuts.
- **D.1 — Theme system (complete)**: light/dark/system, `localStorage`-only
  preference (`nexanote:theme`), class-based Tailwind dark mode (an
  explicit choice can override the OS setting), anti-flash inline script
  in `index.html`, dark token palette in `src/App.css`, BlockNote theme
  sync. Main files: `src/lib/theme.ts`, `src/state/themeStore.ts`.
- **D.2 — Workspace preferences (complete)**: a single versioned
  `localStorage` record (`nexanote.workspace-preferences.v1`) for font
  size, page width (now global, 4 presets — supersedes the Phase 2B
  per-page toggle), sidebar collapsed (promoted from ephemeral
  `uiStore`), breadcrumb visibility, spellcheck, and an explicit
  reduce-motion override. Settings view extended with Appearance/
  Navigation/Editor/Accessibility sections and a confirmed reset action.
  **Deliberately excluded**: sidebar/right-panel drag-resize width
  (needs its own slice — pointer capture, keyboard resize, clamping),
  `showTableOfContents`/`showPageMetadata` (their features don't exist
  yet — D.3/D.4). See
  [WORKSPACE_PREFERENCES.md](WORKSPACE_PREFERENCES.md) for full detail
  including the motion-preference "full never fights the OS setting"
  decision and the spellcheck DOM-attribute approach.
- **D.3 — Editor-block completeness audit (partial)**: full audit table
  in [EDITOR_FEATURE_AUDIT.md](EDITOR_FEATURE_AUDIT.md). **Table added** —
  BlockNote's own official block, with table-aware plain-text extraction
  and link sanitization (its `content` shape isn't an inline-content
  array, so the generic codec paths needed table-specific additions).
  **Callout re-attempted and reverted again** — a fresh implementation
  specifically designed to avoid the Phase 2B failure mode still hit the
  identical defect (confirmed via a dedicated real-browser regression
  test and traced further this time: typed text lands in a new nested
  child block, implicating BlockNote's slash-menu cursor-position
  handling for custom `content: "inline"` blocks specifically) — see
  [EDITOR_FEATURE_AUDIT.md](EDITOR_FEATURE_AUDIT.md) "Callout" for the
  DOM-level evidence and a concrete next-attempt strategy. **Not yet
  done**: table of contents (D.3.13).
- **Not started**: D.4 (page metadata display, duplicate page, recent
  pages, shortcut registry/help dialog).
- **Main files/modules**: `src/lib/theme.ts`, `src/state/themeStore.ts`,
  `src/settings/{workspacePreferences,workspacePreferencesStore,motion}.ts`,
  `src/views/SettingsView.tsx`, `src/components/editor/PageWidthToggle.tsx`,
  `src/lib/blockNoteSchema.ts` (table added), `src/lib/pageContentCodec.ts`
  (table-aware extraction/sanitization added).
- **Database changes**: none — D.1/D.2 are `localStorage` only; D.3's
  table addition is a page-content/codec change, no migration.
- **Tests**: D.1 added 15 Vitest + manual WebKit visual verification; D.2
  added 22 Vitest tests (workspacePreferences, workspacePreferencesStore,
  SettingsView, editor wiring) + 6 new Playwright tests
  (`e2e/workspacePreferences.spec.ts`) + 1 existing Playwright test
  updated for the new 4-preset page-width toggle; D.3 added 7 Vitest
  tests (table codec/plain-text/link-sanitization) + 3 new Playwright
  tests (`e2e/tableBlock.spec.ts`) + 1 real-browser regression test that
  reproduced and confirmed the callout defect before the revert (removed
  along with the reverted code, since it tested a feature no longer
  present) + 2 existing Playwright tests updated to expect "Table" in
  the slash menu.

## Phase J — Offline Whiteboards — **complete, including user-saved templates and a 20-template built-in gallery**

- **Goal**: a real, offline, Miro-like infinite canvas — full-page
  whiteboards with create/draw/autosave/favorite/trash, verified to
  make zero network requests even with non-ASCII text rendering — plus
  the full surrounding product flow: Trash UI, live theme integration,
  export/import, page-links, local images, an embedded page block,
  thumbnails, and built-in templates.
- **Included**: `@excalidraw/excalidraw` installed and audited for real
  (see [DEPENDENCIES.md](DEPENDENCIES.md) and
  [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)); migrations
  `0007_whiteboards` (`whiteboards`, `whiteboard_revisions`,
  `page_whiteboards`), `0008_whiteboard_files` (local image metadata),
  `0009_whiteboard_thumbnails` (cached PNG preview column); a
  `WhiteboardRepository` (full CRUD, hash-deduplicated saves, manual +
  automatic revision policy, favorite/trash/restore/permanent-delete,
  local-file save/list, page-block linking, thumbnail save); a
  Whiteboards home view with a Boards/Trash tab pair, a "New from
  template" picker, and rendered thumbnails; a full-page canvas editor
  with debounced autosave, flush-on-navigate-away, live theme
  following, export (`.excalidraw`/PNG/SVG) and schema-validated
  import, page-linking (`nexanote://page/<uuid>`), and
  attachment-pipeline-backed local images; an embedded `whiteboardNote`
  page block (create/choose existing, lightweight preview, open full
  editor); 5 built-in starter templates (Kanban Board, SWOT Analysis,
  Retrospective, Mind Map, Flowchart Starter). Lazy-loaded throughout so
  Excalidraw's bundle is never parsed unless a whiteboard is actually
  opened.
- **Expanded built-in template gallery** (added a later session): 15
  more templates — Project Roadmap, User Journey, Business Model
  Canvas, Organization Chart, Decision Tree, Timeline, Weekly Planning,
  Goal Planning, Study Plan, Product Planning, Meeting Agenda, Software
  Architecture, Pros and Cons, Eisenhower Matrix, Customer Persona — 20
  total, each carrying a category (Planning/Business/Software/
  Education/Meetings/Brainstorming/Other); `TemplatePickerDialog.tsx`
  gained a search box + category filter once the gallery reached that
  size.
- **User-saved templates** (added a later session): save any open
  whiteboard as a personal, reusable template
  (name/description/category), with a privacy scan + keep/remove
  choice for page links and local images before saving; a Templates
  tab (search, Use/Edit/Duplicate/Export/Delete); the "New from
  template" picker lists user templates above the built-in gallery;
  import an `.excalidraw` file directly as a new template. Extends
  (never replaces) the `whiteboards.is_template`/`template_category`
  columns reserved above — see
  [USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md).
- **Explicitly not included** (see
  [USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md#known-gaps)):
  images embedded in an *imported* `.excalidraw` file are never carried
  over to the resulting template (no source `whiteboard_files` to copy
  from); templates have no thumbnail generation of their own yet.
- **Main files/modules**: `src/db/migrations/0007_whiteboards.ts`,
  `0008_whiteboard_files.ts`, `0009_whiteboard_thumbnails.ts`,
  `0010_whiteboard_template_description.ts`,
  `src/domain/whiteboard.ts`, `src/repositories/whiteboardRepository.ts`,
  `src/hooks/useWhiteboards.ts`, `src/hooks/useUserTemplates.ts`,
  `src/hooks/useWhiteboardAutosave.ts`,
  `src/components/whiteboard/` (`WhiteboardCanvas.tsx`,
  `PageLinkPickerDialog.tsx`, `WhiteboardPickerDialog.tsx`,
  `TemplatePickerDialog.tsx`, `SaveAsTemplateDialog.tsx`,
  `EditTemplateMetadataDialog.tsx`, `ImportTemplateDialog.tsx`),
  `src/lib/whiteboard/` (`pageLink.ts`, `whiteboardExportImport.ts`,
  `whiteboardImages.ts`, `whiteboardThumbnail.ts`, `templates.ts`,
  `templatePrivacyScan.ts`), `src/lib/blocks/whiteboardBlock.tsx`,
  `src/views/WhiteboardsHomeView.tsx`, `src/views/WhiteboardEditorView.tsx`.
- **Database changes**: migrations `0007`/`0008`/`0009`/`0010` (all
  additive only — `0008` a new table, `0009`/`0010` a single nullable
  `ADD COLUMN` each).
- **Tests**: 22 Vitest migration tests (0007/0008/0009/0010), 35 Vitest
  repository tests (27 prior + 8 new template methods), 5 Vitest
  `pageLink` tests, 5 Vitest `templates` tests (now asserting the real
  20-template count, unique ids, and valid categories), 12 Vitest
  `templatePrivacyScan` tests, 25 Playwright tests across
  `e2e/whiteboards.spec.ts`, `e2e/whiteboardBlock.spec.ts`,
  `e2e/userWhiteboardTemplates.spec.ts`, and
  `e2e/builtInTemplateGallery.spec.ts` — including a real
  network-request audit with non-ASCII text entry, a real
  clipboard-pasted image surviving a full editor remount, a real
  rendered PNG thumbnail, a real save-as-template → use →
  edit/duplicate/delete → import loop, and real search/category
  filtering across the 20-template gallery.

## Phase K — Document Tools (PDF Utility Suite) — **Full PDF Tools suite, LibreOffice detection, text-focused PDF-to-DOCX, and NexaNote page export (4 of 6 formats) complete; DOC/DOCX-to-PDF conversion and Page-to-PDF/Page-to-DOCX not started**

- **Goal**: a first-class "Document Tools" workspace section (local PDF
  utilities, office conversion, NexaNote export) — see
  [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md).
- **Included**: the Document Tools home screen (`/document-tools`,
  sidebar-linked) with PDF Tools/Office Conversion/NexaNote Export
  categories, each tool honestly shown as either a real working button
  or a non-interactive "Coming soon" card; a shared conversion job
  state machine (`idle → selecting → validating → preparing →
  processing → finalizing → completed/cancelled/failed`, indeterminate
  progress only, never a fake percentage); **PDF Merge** — select 2+
  PDFs, see real filename/size/page count/encryption status per file,
  reorder, remove, merge, then real Open/Reveal/Start-another actions
  on a real output file; **PDF Split/Extraction** — one input, one or
  more outputs (every page separate / custom ranges / combine selected
  pages into one file), a real, exhaustively-tested page-range parser
  (`1-3,5,8-10` syntax), each output independently Openable/Revealable
  (see [PDF_TOOLS.md](PDF_TOOLS.md) "Known Gaps" — no visual page-
  thumbnail selector yet, reported as partially complete for that
  reason); **PDF Page Organizer** — reorder (Move up/down)/rotate
  (left/right, accumulating correctly modulo 360)/remove-with-restore
  a single PDF's pages non-destructively, then Export (disabled once
  every page is removed, re-enabled the instant one is restored) — same
  "no visual thumbnails yet" partial-completeness caveat as Split;
  **Images to PDF** — combine JPEG/PNG/WebP images into one PDF (one
  image per page) via direct `lopdf` object construction, with real
  page-size (Auto/A4/Letter)/orientation/fit (Contain/Fill)/quality
  (Lossless/High/Medium/Low, JPEG re-encode via the already-present
  `image` crate) options. `lopdf` added for local, pure-Rust PDF
  manipulation (see [DEPENDENCIES.md](DEPENDENCIES.md)). Every job's
  output is written to a dedicated sandboxed `document_tools_output`
  directory (bytes-in/bytes-out over Tauri IPC, no new
  filesystem-access capability, no absolute path ever persisted to
  SQLite); **PDF to Images** — renders selected pages to PNG/JPEG
  entirely client-side via the existing PDF.js infrastructure (no new
  Rust PDF-parsing command at all — only a generic
  `save_document_tool_outputs` command reusing the same atomic-write
  job plumbing), sequential per-page rendering with real cancellation
  and bounded memory; **PDF Metadata Inspector** — real Info-dictionary
  fields (title/author/subject/keywords/creator/producer/dates), page
  count/version, encryption state, a real (not fabricated)
  selectable-text signal sampled from the first 3 pages, a page-
  dimensions summary, Copy-to-clipboard and Export-as-JSON;
  **LibreOffice detection** — a single hardcoded macOS path check
  (`/Applications/LibreOffice.app/...`), a real `--version` probe with
  timeout, and an optional real self-test (builds a genuine minimal
  DOCX, runs a real isolated-profile headless conversion, verifies a
  real `%PDF-`-signed output) — surfaced as a status line on the
  Document Tools home screen. **Real finding**: LibreOffice is not
  installed on this development machine — confirmed both by direct
  inspection and by this feature's own detection logic in a real Rust
  test — see [OFFICE_CONVERSION.md](OFFICE_CONVERSION.md);
  **text-focused PDF-to-DOCX** — real per-page text extraction,
  paragraphs, page breaks between source pages, XML-escaped text, a
  real scanned-PDF detection (never a silently-empty output), via a
  hand-built OOXML writer (no new dependency — the `zip` crate already
  a dependency). See [PDF_TO_DOCX.md](PDF_TO_DOCX.md);
  **NexaNote page export** — a page-header "Export page" menu offering
  Markdown/plain text/HTML/NexaNote JSON, each a pure client-side
  BlockNote-block-tree walker (`src/lib/pageExport/exportBlocks.ts`)
  preserving real structure (headings, nested lists, checklists,
  quotes, fenced code blocks, tables, bold/italic/code/strikethrough,
  links), images embedded as self-contained `data:` URIs via the same
  attachment pipeline `src/lib/blocks/imageBlock.tsx` uses, and a
  JSON attachment manifest with no internal/filesystem fields. Needs no
  Tauri IPC at all — downloads via the same zero-capability
  `triggerDownload` Blob pattern the whiteboard export feature already
  established. See [PAGE_EXPORT.md](PAGE_EXPORT.md).
- **Explicitly not included this slice**: DOC/DOCX-to-PDF conversion
  itself (blocked on the LibreOffice-absent finding above for real
  verification), and Page-to-PDF/Page-to-DOCX export (both need
  substantially more machinery — a real layout/print engine, or an
  OOXML writer covering headings/lists/tables/images — than this
  slice's four implemented formats) — see
  [PAGE_EXPORT.md](PAGE_EXPORT.md) "Known Gaps."
- **Main files/modules**: `src-tauri/src/document_tools/` (`mod.rs`,
  `merge.rs`, `split.rs`, `organize.rs`, `images_to_pdf.rs`,
  `metadata.rs`, `libreoffice.rs`, `pdf_to_docx.rs`),
  `src/lib/documentTools/` (`jobTypes.ts`, `documentToolsErrors.ts`,
  `pdfMerge.ts`, `pdfSplit.ts`, `pdfOrganize.ts`, `imagesToPdf.ts`,
  `pdfToImages.ts`, `pdfMetadata.ts`, `libreoffice.ts`, `pdfToDocx.ts`,
  `pageRanges.ts`), `src/components/documentTools/` (`ToolCard.tsx`,
  `ConversionProgress.tsx`, `OutputActions.tsx`,
  `OutputListActions.tsx`, `ConversionError.tsx`),
  `src/views/DocumentToolsHomeView.tsx`,
  `src/views/documentTools/` (`PdfMergeView.tsx`, `PdfSplitView.tsx`,
  `PdfOrganizeView.tsx`, `ImagesToPdfView.tsx`, `PdfToImagesView.tsx`,
  `PdfMetadataView.tsx`, `PdfToDocxView.tsx`),
  `src/lib/pageExport/exportBlocks.ts`,
  `src/components/pageHeader/PageExportMenu.tsx`.
- **Database changes**: none — job output is never persisted to
  SQLite, only to a sandboxed filesystem directory (see
  [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md)).
  Page export additionally persists nothing at all — not even a
  sandboxed job directory — since it's a plain in-browser download.
- **Tests**: 56 Rust tests (`src-tauri/src/document_tools/`), 19 + 16 + 4
  Vitest tests (`pageRanges.test.ts`, `exportBlocks.test.ts`,
  `PageExportMenu.test.tsx`), 30 + 7 Playwright tests
  (`e2e/documentToolsPdfMerge.spec.ts`,
  `e2e/documentToolsPdfSplit.spec.ts`,
  `e2e/documentToolsPdfOrganize.spec.ts`,
  `e2e/documentToolsImagesToPdf.spec.ts`,
  `e2e/documentToolsPdfToImages.spec.ts`,
  `e2e/documentToolsPdfMetadata.spec.ts`,
  `e2e/documentToolsLibreOffice.spec.ts`,
  `e2e/documentToolsPdfToDocx.spec.ts`, `e2e/pageExport.spec.ts`) —
  including nine real network-request audits.

## Phase L — Editor Productivity: Tab/Shift+Tab Indentation — **complete**

- **Goal**: real Tab/Shift+Tab indentation across every block type,
  with correct per-type semantics — see
  [EDITOR_KEYBOARD_BEHAVIOR.md](EDITOR_KEYBOARD_BEHAVIOR.md).
- **Included**: verified (not reimplemented) that paragraph/heading/
  list-item nesting via Tab/Shift-Tab, table Tab-to-next-cell
  navigation, and toolbar Increase/Decrease indent buttons are all
  already provided by `@blocknote/core`/`@blocknote/react` — set
  `tabBehavior: "prefer-indent"` so Tab always indents regardless of
  toolbar state; built real 4-space, multi-line-selection-aware
  Tab/Shift-Tab indent/outdent for code blocks
  (`src/lib/editor/codeBlockIndentExtension.ts`, replacing the
  built-in's fixed-2-space-no-outdent behavior), on top of a pure,
  independently unit-tested offset-math module
  (`src/lib/editor/codeBlockIndent.ts`); verified Tab never
  structurally indents anything while focus is on an attachment
  block's native control.
- **Main files/modules**: `src/lib/editor/codeBlockIndent.ts`,
  `src/lib/editor/codeBlockIndentExtension.ts`,
  `src/components/editor/BlockNoteEditor.tsx` (wires the extension +
  `tabBehavior`).
- **Database changes**: none.
- **Tests**: 12 Vitest tests (`codeBlockIndent.test.ts` — the tricky
  offset math, unit-tested independently of any editor instance), 9
  Playwright tests (`e2e/editorIndentation.spec.ts` — real
  `blockGroup` DOM nesting-depth verification for paragraph/list Tab,
  table cell navigation, four real code-block indent/outdent
  scenarios including a genuine two-line selection, an attachment
  no-op check, a real network-request audit).

## Phase M — Text Alignment — **complete**

- **Goal**: real block text alignment (Left/Center/Right/Justify) via
  BlockNote's own official `textAlignment` prop and controls — see
  [EDITOR_TEXT_ALIGNMENT.md](EDITOR_TEXT_ALIGNMENT.md).
- **Included**: verified (not reimplemented) that Left/Center/Right
  alignment on paragraph/heading/list/quote/table-cell blocks, real
  multi-block application, and safe skipping of code blocks and every
  attachment block are all already `@blocknote/core`/`@blocknote/react`
  built-ins (`defaultProps.textAlignment`, `TextAlignButton`); added
  the one real gap — a Justify button, via a new
  `NexaNoteFormattingToolbar.tsx` splicing BlockNote's own
  `TextAlignButton` (Justify variant) into the default toolbar item
  list; added real save-time codec validation
  (`sanitizeTextAlignment` in `src/lib/pageContentCodec.ts`, block-level
  and per-table-cell) falling back invalid persisted values to `left`;
  added HTML export fidelity (a real `text-align` style, omitted for
  the default/invalid case) to `pageToHtml`.
- **Main files/modules**: `src/components/editor/NexaNoteFormattingToolbar.tsx`,
  `src/components/editor/BlockNoteEditor.tsx` (wires
  `formattingToolbar={false}` + `FormattingToolbarController`),
  `src/lib/pageContentCodec.ts` (`sanitizeTextAlignment`),
  `src/lib/pageExport/exportBlocks.ts` (`textAlignAttr`/`tableCellAlign`).
- **Database changes**: none — `textAlignment` is an existing BlockNote
  prop already flowing through the same `content_json` column every
  other block prop uses.
- **Tests**: 6 new Vitest tests (`exportBlocks.test.ts`), 10 new Vitest
  tests (`pageContentCodec.test.ts`), 8 Playwright tests
  (`e2e/textAlignment.spec.ts` — all four controls present with real
  accessible labels, a real visual update + autosave, Justify, heading
  alignment, an attachment block proven unaffected, undo restoring the
  default unstyled state, both themes, a real network-request audit).

## Phase N — Page Content-Column Positioning — **complete**

- **Goal**: a workspace preference for the page content column's
  horizontal position (centered/left), with a single shared axis every
  part of a page (breadcrumb, title, metadata, editor) renders within —
  see [CONTENT_POSITIONING.md](CONTENT_POSITIONING.md).
- **Included**: `src/components/layout/PageContentColumn.tsx` — the
  shared max-width/alignment wrapper both `PageView.tsx` (breadcrumb,
  title row, metadata row, loading skeletons) and
  `BlockNoteEditor.tsx` (the editor itself) now render inside, fixing
  a real pre-existing inconsistency where only the editor's own
  private wrapper applied the `pageWidth` preference; a new
  `contentPosition: "centered" | "left"` field on the existing
  versioned `WorkspacePreferences` record (default `"centered"`, the
  app's prior behavior); a matching Settings UI control; `full` page
  width ignores content position entirely.
- **Main files/modules**: `src/components/layout/PageContentColumn.tsx`,
  `src/settings/workspacePreferences.ts`,
  `src/settings/workspacePreferencesStore.ts`,
  `src/views/SettingsView.tsx`, `src/views/PageView.tsx`,
  `src/components/editor/BlockNoteEditor.tsx`.
- **Database changes**: none — a pure `localStorage`-only client
  preference, no SQLite table, no page-content field.
- **Tests**: 3 new Vitest tests (`workspacePreferences.test.ts`), 2 new
  Vitest tests (`workspacePreferencesStore.test.ts` — including a
  structural assertion that the store's own state surface has no side
  channel that could trigger a page-content write), 8 Playwright tests
  (`e2e/contentPositioning.spec.ts` — real bounding-box comparison
  proving the breadcrumb and editor share the exact same left edge and
  width in both modes, real width changes across Narrow/Wide, Full
  ignoring position, persistence, no-autosave verification, a real
  network-request audit).

## Phase O — Focus Mode — **complete**

- **Goal**: an application-level Focus Mode hiding structural chrome
  (sidebar, right details panel) while keeping the active page fully
  editable — see [FOCUS_AND_READING_MODE.md](FOCUS_AND_READING_MODE.md).
- **Included**: a session-only `focusMode` field on the existing
  `uiStore` (never persisted, never auto-reopened after a restart);
  `AppShell.tsx` conditionally skips rendering the sidebar/right panel
  (never mutating their own underlying state, so exiting always shows
  exactly the prior layout); an "Enter Focus Mode" action in
  `PageHeaderActions.tsx` and a dedicated "Exit Focus Mode" button
  rendered only while active; `Cmd/Ctrl+Shift+F` toggles it from
  anywhere; `Escape` exits it, deferring to any open dialog or active
  Excalidraw interaction first.
- **Real bug found and fixed via a failing Playwright test**: the
  Escape-priority guard initially used a bubble-phase `window`
  listener, which (because `document`-level listeners — used by every
  existing dialog/panel — fire before `window`-level ones during the
  bubble phase) ran *after* a dialog had already closed itself,
  defeating the "let the dialog close first" check. Fixed by switching
  to the capture phase, which deterministically runs first.
- **Main files/modules**: `src/state/uiStore.ts`,
  `src/hooks/useViewModeKeyboardShortcuts.ts` (renamed from
  `useFocusModeKeyboardShortcut.ts` in Phase P below, once it also
  covered Reading Mode's Escape priority),
  `src/components/layout/AppShell.tsx`,
  `src/components/layout/FocusModeToggle.tsx`,
  `src/components/pageHeader/PageHeaderActions.tsx`.
- **Database changes**: none.
- **Tests**: 5 new Vitest tests (`uiStore.test.ts`), 10 new Playwright
  tests (`e2e/focusMode.spec.ts` — sidebar/panel hide-and-restore, the
  keyboard shortcut, Escape priority against an open dialog [the real
  bug above], content/save-status preservation, theme interaction,
  no-autosave, no-persistence-across-reload, a real network-request
  audit).

## Phase P — Reading Mode — **complete**

- **Goal**: a separate, read-only view of the active page's editor,
  composing independently of Focus Mode — see
  [FOCUS_AND_READING_MODE.md](FOCUS_AND_READING_MODE.md).
- **Included**: verified (not reimplemented) that `@blocknote/react`'s
  `BlockNoteView` already gates drag handles, the slash menu, table
  handles, and the placeholder on its own `editable` prop
  (`editor.isEditable`) at the core-extension level; passes
  `editable={!readingMode}` and additionally skips rendering the
  slash-menu/side-menu/formatting-toolbar controllers entirely
  (defense-in-depth); a comfortable-line-height CSS rule scoped to
  `[data-reading-mode="true"]`; real link-click-to-open support via
  `@tauri-apps/plugin-opener`'s `openUrl` (an already-granted
  capability and already-installed dependency, unused in the frontend
  until now) since contenteditable's own click-suppression no longer
  applies once the region is read-only; a page-header toggle button
  (no dedicated keyboard shortcut — no View menu or command palette
  exists yet to register one in, per the directive's own guidance);
  `Escape` exits Reading Mode first when both modes are active,
  extending the same capture-phase guard Focus Mode's hook already
  used (renamed to `useViewModeKeyboardShortcuts.ts`).
- **Real bug found and fixed via a failing Playwright test**: the
  link-click-to-open assertion initially read
  `window.__nexanoteOpenedUrls` immediately after the click and found
  it empty — the handler's `import("@tauri-apps/plugin-opener")` is a
  real async module load, not instant. Fixed by polling
  (`expect(...).toPass()`) instead of asserting synchronously.
- **Main files/modules**: `src/state/uiStore.ts`,
  `src/hooks/useViewModeKeyboardShortcuts.ts`,
  `src/components/editor/BlockNoteEditor.tsx`, `src/App.css`,
  `src/components/pageHeader/PageHeaderActions.tsx`,
  `e2e/fixtures/fakeTauriInternals.ts` (new `plugin:opener|open_url`
  mock, recording calls to `window.__nexanoteOpenedUrls` for tests).
- **Database changes**: none.
- **Tests**: 3 new Vitest tests (`uiStore.test.ts`), 10 new Playwright
  tests (`e2e/readingMode.spec.ts` — real `contenteditable` attribute
  toggling, slash-menu/toolbar suppression, typing-has-no-effect,
  width/position preservation, Focus Mode composition and Escape
  ordering, no autosave/version/recovery side effect, both themes, a
  real link-click-opens-externally test [the real bug above, now
  covered], a real network-request audit).

## Phase Q — Current-Page Find and Replace — **complete**

- **Goal**: a real `Cmd/Ctrl+F` find/replace panel scoped to the
  active page's editor — never the browser/WebView's own find
  overlay — with Turkish-Unicode-correct case folding and word
  boundaries, and replace that preserves surrounding formatting.
  Full design: `docs/FIND_AND_REPLACE.md`.
- **Matching**: `src/lib/editor/findReplace.ts`, a pure,
  ProseMirror-independent module. Case folding uses
  `text.toLocaleLowerCase("tr")` (not plain `.toLowerCase()`, which
  uses incorrect English rules for `İ`/`I`); whole-word boundaries use
  a Unicode-aware `/[\p{L}\p{N}_]/u` test instead of ASCII-only regex
  `\b`.
- **Document integration**: `src/lib/editor/findReplaceExtension.ts`
  walks `doc.descendants()` to build a searchable text index,
  structurally skipping attachment block subtrees (`image`, `pdf`,
  `genericFile`, `audioNote`, `whiteboardNote` — these have
  `content: "none"` in the schema, so runtime button labels like
  "Click to upload a file" can never leak into a match). A
  ProseMirror `Plugin` renders runtime-only `Decoration.inline`
  highlights, never written into the page's stored JSON.
- **Replace**: `tr.insertText(replacement, from, to)` — the same
  mechanism used when typing over a selection, preserving marks
  common across the replaced range. `Replace all` iterates matches in
  reverse document order within one transaction. Disabled (with a
  visible explanation) whenever the editor is not editable — Reading
  Mode and history/version preview.
- **Keyboard**: `Cmd/Ctrl+F` opens the panel via a component-local
  listener in `BlockNoteEditor.tsx` (only registered while a page
  editor is mounted). `Enter`/`Shift+Enter` cycle matches; `Escape`
  closes the panel. `useViewModeKeyboardShortcuts.ts`'s dialog-
  priority guard was extended to recognize
  `[role="search"][aria-label="Find and replace"]`, so Escape closes
  the find panel first without also exiting Focus Mode on the same
  keypress.
- **Main files/modules**: `src/lib/editor/findReplace.ts`,
  `src/lib/editor/findReplaceExtension.ts`,
  `src/hooks/useFindReplace.ts`,
  `src/components/editor/FindReplacePanel.tsx`,
  `src/components/editor/BlockNoteEditor.tsx`,
  `src/hooks/useViewModeKeyboardShortcuts.ts`, `src/App.css`.
- **Database changes**: none — all highlighting is runtime-only
  ProseMirror decoration state.
- **Tests**: 18 new Vitest unit tests (`findReplace.test.ts` —
  case sensitivity, whole-word matching, overlapping matches, and a
  full Turkish Unicode suite: İstanbul/istanbul/İSTANBUL, ışık,
  süreç, individual ş/ğ/ı/İ, case-sensitive İ-vs-ASCII-I, mixed
  Turkish/English text), 17 new Playwright tests
  (`e2e/findAndReplace.spec.ts` — opening via Cmd/Ctrl+F, match
  highlighting/counting, Next/Previous cycling and wraparound,
  case-sensitive and whole-word toggles, Replace with undo, Replace
  All, bold-formatting preservation across a replace, attachment-
  content exclusion, Escape-vs-Focus-Mode priority, Reading-Mode
  replace-disabled, a dedicated Turkish Unicode suite, a
  no-external-network-requests audit).

## Phase R — Table of Contents — **complete**

- **Goal**: a collapsible panel showing a page's H1-H3 headings,
  derived live from the document — never stored — with click-to-scroll
  and keyboard navigation. Full design: `docs/TABLE_OF_CONTENTS.md`.
- **Derivation**: `src/lib/editor/tableOfContents.ts`'s
  `extractHeadings(blocks)` walks the block tree (including nested
  children), collecting `heading` blocks at level 1-3, flattening text
  via `extractInlineText` (newly exported from `pageContentCodec.ts` —
  reused, not duplicated). Empty/whitespace-only headings are skipped;
  duplicate heading text is kept as separate entries (each heading
  block has its own unique id).
- **Live updates**: `src/hooks/useTableOfContents.ts` recomputes on
  every editor `onChange`, alongside the existing autosave and
  recovery-draft notifiers — a cheap synchronous document walk, no
  debouncing or cancellation needed.
- **Click-to-scroll**: `editor.setTextCursorPosition(id, "start")` +
  `editor.focus()` (BlockNote's own public cursor API) plus a
  `[data-id="…"]` DOM query and `scrollIntoView`.
- **Preference**: `showTableOfContents` on `WorkspacePreferences`
  (default `false`), toggled by an icon button next to the page width
  toggle. Hidden during Focus Mode (same "nonessential navigation
  chrome" treatment as the sidebar/right panel — only the *rendering*
  is gated, so the panel reappears exactly as it was after exiting);
  fully functional during Reading Mode.
- **Known, documented gap**: NexaNote's existing version-history
  preview is plain-text only (no live editor for historical content),
  so the table of contents only exists for the page currently open in
  its live editor — not for a historical version being previewed. See
  `docs/TABLE_OF_CONTENTS.md` "History Preview" for the full rationale.
- **Main files/modules**: `src/lib/editor/tableOfContents.ts`,
  `src/hooks/useTableOfContents.ts`,
  `src/components/editor/TableOfContentsPanel.tsx`,
  `src/components/editor/BlockNoteEditor.tsx`,
  `src/settings/workspacePreferences.ts`,
  `src/settings/workspacePreferencesStore.ts`.
- **Database changes**: none — the table of contents is entirely
  derived at render time.
- **Tests**: 8 new Vitest unit tests (`tableOfContents.test.ts`), 13
  new Playwright tests (`e2e/tableOfContents.spec.ts` — default
  collapsed state, empty-state message, live population while typing,
  empty/duplicate heading handling, real click-to-scroll cursor
  movement, arrow-key navigation, Focus Mode hide/restore, Reading
  Mode compatibility, no autosave/version/recovery side effect, both
  themes, preference persistence across reload, a no-external-network-
  requests audit).

## Phase S — Page Metrics and Save Status — **complete**

- **Goal**: a derived word/character/reading-time summary next to the
  existing save-status indicator. Full design:
  `docs/PAGE_METRICS.md`.
- **Save status**: already fully implemented before this slice
  (`SaveStatusIndicator.tsx` covers Saved/Unsaved/Saving/Error) — no
  new work needed there; this slice adds the metrics that sit next to
  it.
- **Word counting**: `src/lib/editor/pageMetrics.ts`'s `countWords`
  uses `Intl.Segmenter("tr", { granularity: "word" })`, correct for
  both Turkish and English text (agglutinated and apostrophe-joined
  Turkish forms counted as single words); falls back to a plain
  whitespace split when `Intl.Segmenter` is unavailable or throws —
  both paths independently unit-tested, not just the primary path
  assumed reliable.
- **Character count**: length of the existing `extractPlainText`
  output, trimmed of leading/trailing whitespace only (internal spaces
  and block-separating newlines counted, matching most word
  processors' "characters with spaces").
  **Reading time**: `Math.max(1, round(wordCount/200))` minutes, `0`
  for an empty page, labeled with a leading `~` in the UI to signal
  it's a non-scientific estimate.
- **Attachment/audio/whiteboard counts**: a plain block-type walk
  (including nested children); shown only when nonzero.
- **No side effects**: recomputes only from the editor's own
  `onChange`, alongside the existing autosave/recovery/table-of-
  contents notifiers — never itself writes to `page_contents`,
  `page_versions`, `recovery_drafts`, or `updated_at`.
- **Main files/modules**: `src/lib/editor/pageMetrics.ts`,
  `src/hooks/usePageMetrics.ts`,
  `src/components/editor/PageMetricsBar.tsx`,
  `src/components/editor/BlockNoteEditor.tsx`.
- **Database changes**: none — entirely derived at render time.
- **Tests**: 18 new Vitest unit tests (`pageMetrics.test.ts` —
  English/Turkish word counting, both fallback paths exercised
  directly, character counting, reading-time floor and multi-minute
  cases, attachment/audio/whiteboard counting including nested blocks,
  confirming an attachment's UUID never contributes to a count), 8 new
  Playwright tests (`e2e/pageMetrics.spec.ts` — zero-state, live
  updates while typing, Turkish text, reading-time floor, image
  counted as an attachment, no interference with save status,
  visibility during Reading Mode, a no-external-network-requests
  audit).

## Phase T — Page to PDF Export — **complete**

- **Goal**: a real, local, controllable PDF export for the current
  page — no browser print dialog, no cloud, no screenshot. Full
  design: `docs/PAGE_TO_PDF_EXPORT.md`.
- **Architecture**: TypeScript (`src/lib/pageExport/pdfDrawPlan.ts`)
  walks the block tree (reusing the same attachment/whiteboard
  repositories every other page feature uses) into a JSON draw plan;
  Rust (`src-tauri/src/document_tools/page_to_pdf.rs`) performs the
  real layout — word wrap, page breaks, headings, list prefixes with
  real incrementing numbers, quote bars, code-block backgrounds, table
  grids, real `/Annots` link annotations, and image placement — via
  direct `lopdf` object construction, reusing `images_to_pdf.rs`'s
  image-embedding approach. No new dependency.
- **Fonts**: the PDF standard-14 set (Helvetica family + Courier) with
  WinAnsiEncoding, no font embedded. Documented limitation: Turkish
  `ı`/`İ`/`ş`/`ğ` (and capitals) aren't in WinAnsiEncoding and are
  substituted with their closest ASCII form; `ç`/`ö`/`ü` (and capitals)
  *are* representable and render correctly.
- **Two real bugs found and fixed via actually rendering a generated
  PDF** (`qlmanage -t`, macOS's own QuickLook/PDFKit engine — a real
  renderer independent of `lopdf`'s own parser, which the Rust unit
  tests already used for reopening): a bullet glyph rendering as `?`
  (cp1252's 0x80-0x9F symbol range needed explicit mappings, not just
  the generic codepoint-equals-byte passthrough), and — more
  seriously — every non-ASCII character rendering as UTF-8-replacement
  mojibake, because the content stream was being built as a Rust
  `String` and WinAnsi bytes aren't valid UTF-8 on their own
  (`String::from_utf8_lossy` was silently corrupting them). Fixed by
  changing the content buffer to `Vec<u8>` and splicing encoded bytes
  in directly, never through a UTF-8 round trip.
- **Whiteboard snapshot**: a `whiteboardNote` block exports its title
  plus a real embedded image of its cached thumbnail PNG when one
  exists (reusing the same image-embedding path as a regular image
  block) — satisfies the directive's own final-audit example check
  ("PDF export includes whiteboard snapshot").
- **Output**: writes to the same sandboxed `document_tools_output`
  directory every Document Tools command uses (unlike the other four
  page-export formats, which are plain browser downloads), offered via
  Open/Reveal in the export menu.
- **Main files/modules**: `src-tauri/src/document_tools/page_to_pdf.rs`,
  `src/lib/pageExport/pdfDrawPlan.ts`,
  `src/lib/documentTools/pageToPdf.ts`,
  `src/components/pageHeader/PageExportMenu.tsx`.
- **Database changes**: none.
- **Tests**: 16 new Rust unit tests (real PDF reopening via
  `Document::load_mem`, page count/MediaBox/Annots assertions, the
  bullet-glyph regression, Turkish substitution, image embedding, word
  wrap, oversized/invalid image rejection), 15 new Vitest unit tests
  (`pdfDrawPlan.test.ts` — real incrementing numbered-list counters
  with reset/isolation, style/link runs, attachment/whiteboard
  references, no UUID/path leakage), 2 new Playwright tests plus the
  existing page-export suite updated for a fifth format. Beyond
  machine-checked tests, a real PDF was generated, written to disk,
  and independently verified with `file` (libmagic) and rendered to an
  image via `qlmanage -t` — the process that caught both real bugs
  above.

## Phase U — Page to DOCX Export — **complete**

- **Goal**: a real, editable `.docx` export for the current page,
  completing the originally-scoped "Page-to-PDF and Page-to-DOCX" gap
  from the earlier page-export slice. Full design:
  `docs/PAGE_TO_DOCX_EXPORT.md`.
- **Real scope win from reuse**: the PDF exporter's draw plan
  (`buildPdfDrawPlan`/`PdfDrawOp`) was never PDF-specific — it's
  already format-agnostic structured content (headings, paragraphs,
  lists, quotes, code, tables, images, references). This slice needed
  **no new TypeScript block-walking or attachment-resolution logic at
  all** — only a new Rust command
  (`src-tauri/src/document_tools/page_to_docx.rs`) consuming the exact
  same `DrawOp`/`Run` types `page_to_pdf.rs` already defines, and
  drawing OOXML instead of PDF operators.
- **No new dependency**: reuses the `zip` crate already added for the
  existing text-focused PDF-to-DOCX conversion, and the same
  hand-built-OOXML technique.
- **Real content, not just text**: unlike the existing PDF-to-DOCX
  tool's flat-paragraph dump, this writes real `w:tbl` tables, real
  `w:hyperlink` relationships (opens the actual URL in Word), and real
  embedded images (`w:drawing`/`a:blip`, EMU-sized, scaled to fit
  content width) — including a whiteboard's cached thumbnail, same as
  the PDF exporter.
- **No WinAnsi constraint**: unlike PDF export, DOCX text is plain
  UTF-8 XML — full Unicode, no Turkish character substitution needed
  or performed (verified: İstanbul/ışık/şeker/çalışmak round-trip
  exactly).
- **Honest, documented limitations**: list markers are literal text
  prefixes (•/1./☑/☐), not native Word numbering
  (`numbering.xml`/`w:numPr`); headings are bold/larger direct run
  formatting, not named paragraph styles (no `styles.xml`) — the same
  "text-focused, not pixel-perfect" spirit as the existing PDF-to-DOCX
  tool's own documented limitations.
- **Validation**: beyond Rust unit tests reopening every generated
  archive with `zip::ZipArchive`, a real `.docx` was generated,
  written to disk, and independently verified with `file` (reporting
  "Microsoft Word 2007+") and macOS's own `textutil -convert txt`
  (Apple's real DOCX importer, correctly extracting every piece of
  content) and `qlmanage -t` (confirming visual formatting).
- **Main files/modules**: `src-tauri/src/document_tools/page_to_docx.rs`,
  `src/lib/documentTools/pageToDocx.ts`,
  `src/components/pageHeader/PageExportMenu.tsx`.
- **Database changes**: none.
- **Tests**: 12 new Rust unit tests (required OOXML parts present,
  empty-page validity, real incrementing list numbers, checkbox
  glyphs, real hyperlink relationships, real table rows, real image
  media parts, Turkish text preserved exactly, XML escaping,
  oversized/invalid image rejection, code-block formatting), 1 new
  Playwright test plus the existing page-export suite updated for a
  sixth format.

## Phase I — Stabilization and Attachment Block Redesign — **complete**

- **Goal**: a real, user-reported transcription crash and a real,
  user-reported PDF/file card visual bug, both fixed before any new
  visually impressive feature work began.
- **Transcription crash fix**: root-caused via code audit (no real
  crash report existed to reproduce against in this environment) to
  `transcribe_audio_attachment_with` holding the app's single shared DB
  mutex across the entire native call — an unbounded permission-dialog
  wait plus up to 300s of recognition — freezing autosave and every
  other DB command for that window. Fixed by restructuring the command
  into three phases so the lock is never held across the native call,
  adding a per-attachment in-flight guard, bounding the previously-
  unbounded permission wait, and hardening the Swift bridge
  (autorelease pool, duplicate-callback guard, file-existence
  pre-check). Full writeup: `docs/TRANSCRIPTION_CRASH_ANALYSIS.md`.
- **UI interaction audit**: `docs/UI_INTERACTION_AUDIT.md` — the app's
  two real modal components (`SidePanel`, `ConfirmationDialog`) audited
  clean (no transform-on-ancestor bug, real focus trap, real Escape/
  backdrop-click handling); no custom dropdown/popover/context-menu
  exists to audit. Empirically confirmed via all 83 existing Playwright
  tests continuing to pass.
- **Attachment block redesign**: the PDF/file card visual bug (fields
  and actions rendering concatenated) was root-caused to
  `pdfBlock.tsx`/`genericFileBlock.tsx` referencing custom CSS classes
  that had no corresponding CSS rule anywhere in the codebase. Fixed
  with a new shared component set (`src/components/attachments/
  AttachmentCard.tsx`) using plain Tailwind utilities — applied to the
  PDF card, the entire embedded PDF viewer (toolbar, password prompt,
  search panel, thumbnail sidebar — all had the identical bug), and the
  generic file card. Full writeup: `docs/ATTACHMENT_BLOCK_DESIGN.md`.
- **Tests**: 3 new Rust tests (98 total), 1 new Vitest test (585 total,
  after this phase's earlier +1 from the crash-safety slice — see
  below), all existing Playwright/Vitest/Rust tests continue passing
  unmodified in behavior.
- **Explicitly not started this phase**: editor UX (Tab/indent,
  alignment, focus mode, find/replace), whiteboards, whiteboard
  templates, Document Tools (PDF manipulation, DOC/DOCX↔PDF
  conversion), and page export — see the session handoff for why (this
  phase's stabilization work, done properly with real root-causing
  rather than guessing, used the available session time).

## Phase H — Offline Audio Transcription — **complete; live dictation still deferred**

- **Goal**: transcribe an existing audio note to text, entirely
  on-device, no cloud speech API, ever.
- **Included**: a native Swift↔Rust bridge to Apple's `Speech`
  framework (`src-tauri/native/SpeechBridge.swift`,
  `src-tauri/src/speech.rs`) with a real, verified feasibility gate
  (Xcode Command Line Tools proved sufficient); six new Tauri commands;
  a "Transcribe audio" action on the existing audio block with its own
  state machine, distinct from playback state; an editable review panel
  (Save/Insert below/Insert at cursor/Copy/Retranscribe/Discard) that
  never auto-inserts; retranscription protection for user-edited
  transcripts (explicit Replace/Keep prompt, never a silent overwrite);
  English/Turkish initial language support with a persisted last-used
  preference. See [NATIVE_SPEECH_BRIDGE.md](NATIVE_SPEECH_BRIDGE.md) and
  [OFFLINE_AUDIO_TRANSCRIPTION.md](OFFLINE_AUDIO_TRANSCRIPTION.md) for
  the full account, including exactly what was and wasn't verified
  against a real device.
- **Explicitly excluded this phase**: live dictation (a distinct,
  separate feature — streaming partial results, cursor anchoring,
  spoken punctuation), search-readiness/plain-text extraction of
  transcripts, and create-child-page-from-transcript — see
  [OFFLINE_AUDIO_TRANSCRIPTION.md](OFFLINE_AUDIO_TRANSCRIPTION.md#known-gaps--deferred-scope).
  No `/dictate` command or "Record Audio"-mislabeled dictation action
  exists anywhere in the shipped code.
- **Main files/modules**: `src-tauri/native/SpeechBridge.swift`,
  `src-tauri/build.rs`, `src-tauri/src/speech.rs`,
  `src/repositories/transcriptRepository.ts`,
  `src/hooks/useTranscription.ts`,
  `src/components/editor/TranscriptReviewPanel.tsx`,
  `src/lib/blocks/audioBlock.tsx` (extended, not replaced).
- **Database changes**: none — the existing `audio_transcripts` table
  (created empty by migration `0006_audio_attachments`) already matched
  requirements exactly.
- **Tests**: 13 new Rust tests (95 total), 16 new Vitest tests (13
  repository + 3 audio block), 4 new Playwright tests
  (`e2e/audioTranscription.spec.ts`) using a deterministic in-memory
  fake repository — the real native bridge is never used in automated
  tests.

## Phase G — Local Audio Notes — **recording/import/playback complete; transcription and live dictation deferred**

- **Goal**: record or import a voice note, keep it playable inside a
  page, fully offline.
- **Included**: `getUserMedia`/`MediaRecorder`-based local recording
  (no native bridge needed for this part — see
  [AUDIO_NOTES_ARCHITECTURE.md](AUDIO_NOTES_ARCHITECTURE.md) "Native
  Bridge Decision"), local file import (WAV/M4A only — MP3 deliberately
  excluded, not validated), a custom `audioNote` block (named to avoid
  a real, reproducible collision with BlockNote's own stock `audio`
  block type) with a full player (play/pause/seek/skip/mute/speed/
  caption/replace/reveal/open-externally), migration `0006` (audio
  attachment kind + metadata columns + an empty, forward-looking
  `audio_transcripts` table), and zero required changes to backup/
  version-history/recovery/trash (all were already kind-agnostic).
- **Explicitly excluded this phase**: on-device transcription and live
  dictation — investigated, requires a genuine Swift/Speech-framework
  native bridge outside this session's verifiable scope; no
  transcription UI or `/dictate` command exists anywhere in the shipped
  code (no fake button). See
  [AUDIO_NOTES_ARCHITECTURE.md](AUDIO_NOTES_ARCHITECTURE.md)
  "Transcription and Dictation Status" for the full reasoning and what
  a future attempt would need. **Transcription was later completed —
  see Phase H below.** Live dictation remains deferred.
- **Main files/modules**: `src-tauri/src/attachments.rs` (`store_audio`),
  `src-tauri/Info.plist` (new — microphone usage description),
  `src/lib/audio/{audioRecorder,audioPlaybackCoordinator}.ts`,
  `src/hooks/useAudioRecorder.ts`, `src/lib/blocks/audioBlock.tsx`.
- **Database changes**: migration `0006_audio_attachments`.
- **Tests**: 12 new Rust attachment tests + 1 new Rust backup test (82
  total), 9 new migration tests, ~30 new Vitest tests across audio
  recorder/coordinator/block/repository, 5 new Playwright tests
  (`e2e/audioBlock.spec.ts`) using a deterministic fake
  `MediaRecorder`/`getUserMedia` (the real microphone is never used in
  automated tests) — plus 2 existing Playwright tests updated to expect
  "Audio" in the slash menu. A genuine flaky-test investigation during
  this phase found and fixed a real bug (missing vs. unsupported/corrupt
  audio were conflated into one state) — see the architecture doc's
  "Testing Notes" for the full account.

## Phase 2C2 — Editor Extensions (Not Started)

- **Goal**: everything still deferred from Phase 2B/2C1 above — a callout
  block (redone correctly this time), a math/equation block, a simple
  table block, and `page_versions` history snapshots. **Non-image
  attachment types (PDF, generic files) are no longer part of this
  phase's scope — see Phase B above, complete.**
- **Excluded from 2C2 too**: databases-as-blocks (Phase 5+), BlockNote XL
  packages (licensing — see [DEPENDENCIES.md](DEPENDENCIES.md)).
- **Risks**: BlockNote schema evolution requiring `schema_version` bumps
  and migration/conversion logic for already-stored documents; a math
  block would need a new rendering dependency requiring its own license
  review.

## Phase 3 — Attachments and PDF Support — **superseded by Phase B, complete**

This phase's original Step-1 sketch (file import, MIME validation, a
PDF.js viewer) was implemented in full as Phase B above, with a more
conservative generic-file allow-list and a more detailed viewer feature
set than originally sketched here (thumbnails, search, password
handling, fit modes, rotation). Thumbnail generation *for images*
specifically (a separate concept from the PDF page-thumbnail sidebar
Phase B added) remains not implemented — see
[ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md). See
[PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) for the actual implementation
this phase's goal became.

## Phase 4 — Global Search

- **Goal**: Instant full-text search across all non-trashed pages.
- **Included**: `search_index` FTS5 table, sync-on-save, search UI (command
  palette style), ranking/snippets.
- **Excluded**: fuzzy semantic search, AI-assisted search (Phase 11).
- **Main files/modules**: `src/repositories/searchRepository.ts`,
  `src/components/SearchPalette/`.
- **Database changes**: `search_index` FTS5 virtual table goes live.
- **Tests required**: repository tests for index sync on create/update/
  delete/restore.
- **Completion criteria**: search returns correct results within
  milliseconds on a few thousand test pages.
- **Risks**: keeping FTS5 in sync through all page lifecycle transitions
  (trash/restore/permanent delete).

## Phase 5 — Database Table View

- **Goal**: First "database" (Notion-style structured collection) view:
  table.
- **Included**: `databases`, `database_properties`, `property_values`
  tables go live; TanStack Table-based table view; property types
  (text/number/select/date/checkbox).
- **Excluded**: relations/rollups (Phase 7), other views (Phase 6).
- **Main files/modules**: `src/repositories/databaseRepository.ts`,
  `src/components/DatabaseTable/`.
- **Database changes**: `databases`, `database_properties`,
  `property_values` (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) future
  areas — detailed schema to be written at start of this phase).
- **Tests required**: repository tests for property CRUD and value storage.
- **Completion criteria**: user can define a simple table database and add
  rows/records (each a real page).
- **Risks**: property-value storage model (typed columns vs. generic
  JSON/EAV) is a real design decision deferred to this phase's own ADR.

## Phase 6 — Board, List, Gallery and Calendar Views

- **Goal**: Additional views over the same database records.
- **Included**: `database_views` table, board (kanban via dnd-kit), list,
  gallery, calendar (FullCalendar, non-premium plugins only).
- **Excluded**: recurring events (Phase 8), resource/timeline premium
  calendar views.
- **Main files/modules**: `src/components/DatabaseBoard/`,
  `src/components/DatabaseCalendar/`, etc.
- **Database changes**: `database_views` goes live.
- **Tests required**: view-config repository tests; drag-and-drop
  component tests.
- **Completion criteria**: the same records render correctly across all
  view types.
- **Risks**: FullCalendar premium-plugin licensing boundary (see
  [DEPENDENCIES.md](DEPENDENCIES.md)).

## Phase 7 — Relations, Rollups and Formulas

- **Goal**: Cross-database links and computed values.
- **Included**: `relations`, `rollups` tables; formula evaluation engine
  (local, no external calls).
- **Excluded**: cross-app data import for relations.
- **Main files/modules**: `src/repositories/relationRepository.ts`,
  `src/domain/formula/`.
- **Database changes**: `relations`, `rollups` go live.
- **Tests required**: formula evaluation unit tests; relation cascade tests.
- **Completion criteria**: a rollup value updates correctly when a related
  record changes.
- **Risks**: formula engine complexity/scope creep — keep to a small,
  well-tested operator set initially.

## Phase 8 — Task Management and Reminders

- **Goal**: Tasks as a specialized database + due dates/reminders.
- **Included**: `reminders`, `recurring_tasks` tables; local notification
  scheduling (OS-level, no network).
- **Excluded**: shared/collaborative task assignment (no multi-user model
  exists).
- **Main files/modules**: `src/repositories/reminderRepository.ts`.
- **Database changes**: `reminders`, `recurring_tasks` go live.
- **Tests required**: recurrence-rule generation tests; reminder scheduling
  tests.
- **Completion criteria**: a recurring task correctly generates future
  instances and a local reminder fires.
- **Risks**: macOS local notification permissions/APIs via Tauri.

## Phase 9 — Import, Export, and Backup Restore

- **Goal**: Data portability and disaster recovery.
- **Status**: backup **creation and verification** were implemented ahead
  of schedule in Phase C — see
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). This phase's remaining
  scope is **backup restore** (the piece Phase C explicitly deferred — see
  that document's "Known Limitations") plus Markdown/HTML export.
- **Included**: Markdown/HTML export; backup restore UI/command completing
  the process `BACKUP_AND_RECOVERY.md` documents but does not implement
  (atomic live-database/attachment-tree swap, with the previous state
  moved aside rather than deleted so a failed restore can roll back).
- **Excluded**: Notion import (explicitly excluded per project scope).
- **Main files/modules**: `src-tauri/src/backup.rs` (extend with
  `restore_backup`), `src/repositories/backupRepository.ts` (add
  `restoreBackup`), `src/services/exportService.ts` (new).
- **Database changes**: none (uses the Phase C `backup_records` schema).
- **Tests required**: backup restore integration tests (see
  [TESTING_STRATEGY.md](TESTING_STRATEGY.md) "Backup and Restore Testing").
- **Completion criteria**: a backup can be restored to reproduce identical
  application state.
- **Risks**: restore safety (must never silently destroy live data on a
  failed restore) — this is precisely the risk Phase C judged not yet
  solved carefully enough to ship.

## Phase 10 — Security and Application Lock

- **Goal**: Optional local passphrase lock; revisit encryption-at-rest.
- **Included**: app lock screen, passphrase hash storage, lock timeout
  setting; encryption strategy decision (ADR) and possible implementation.
- **Excluded**: any cloud-based recovery of a forgotten passphrase (would
  violate the no-cloud principle) — local-only recovery mechanisms only, or
  explicit "no recovery" tradeoff communicated to the user.
- **Main files/modules**: `src/services/authLockService.ts`.
- **Database changes**: `application_settings` entries for lock config; no
  new table expected.
- **Tests required**: lock/unlock unit tests; timeout behavior tests.
- **Completion criteria**: app can be locked and requires the correct
  passphrase to unlock; wrong passphrase is rejected.
- **Risks**: getting local key derivation right (see
  [SECURITY.md](SECURITY.md) — deferred to this phase's ADR).

## Phase 11 — Optional Offline AI

- **Goal**: Optional, fully local AI assistance (e.g. local model
  inference), never a cloud API call.
- **Included**: local model integration (exact approach TBD/ADR), clearly
  labeled as optional and off by default.
- **Excluded**: any remote model API — would violate the no-cloud-dependency
  principle; if ever reconsidered, requires explicit user opt-in and a
  documented exception to project principles, not a default behavior.
- **Main files/modules**: `src/services/aiService.ts`.
- **Database changes**: TBD based on chosen approach.
- **Tests required**: TBD.
- **Completion criteria**: TBD — this phase is intentionally the least
  specified, pending local-AI landscape research at the time it's picked up.
- **Risks**: local model size/performance on typical hardware; scope
  creep risk is highest in this phase.

## Phase 12 — Packaging and Release

- **Goal**: Polished, distributable macOS build.
- **Included**: app icon, code signing/notarization (if distributed beyond
  the single user's own machine), release build tuning, auto-update
  strategy decision (likely none, to preserve zero-network-dependency, or
  an explicit opt-in manual-check-only updater).
- **Excluded**: Mac App Store distribution (unless separately decided).
- **Main files/modules**: `src-tauri/tauri.conf.json` (bundle config),
  CI/release scripts if introduced.
- **Database changes**: none.
- **Tests required**: full build verification on a clean machine/VM.
- **Completion criteria**: a signed (or locally-trusted) `.app`/`.dmg`
  installs and runs standalone.
- **Risks**: notarization requires an Apple Developer account — a real
  external dependency decision to flag to the user before this phase.
