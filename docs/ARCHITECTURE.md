# NexaNote — Architecture

## High-Level System Architecture

NexaNote is a Tauri 2 desktop application. The Rust side owns the OS
boundary (window, filesystem access, SQLite connection lifecycle via the
official Tauri SQL plugin); the TypeScript/React side owns the UI and all
business/domain logic that doesn't strictly need to run in Rust. There is no
server process and no network layer.

```mermaid
flowchart TB
    subgraph OS["macOS"]
        FS["Local Filesystem<br/>(App Data Directory)"]
    end

    subgraph Tauri["Tauri 2 Shell (Rust)"]
        Core["Tauri Core / WebView Host"]
        SQLPlugin["@tauri-apps/plugin-sql<br/>(SQLite driver)"]
        Capabilities["Capabilities / Permissions"]
    end

    subgraph Frontend["React + TypeScript (WebView)"]
        UI["UI Components<br/>(shadcn/ui, Tailwind)"]
        Store["Zustand Stores<br/>(ephemeral UI state)"]
        Domain["Domain Layer<br/>(entities, validation - Zod)"]
        Repo["Repository / Service Layer"]
        Router["Routing (page navigation)"]
    end

    UI --> Router
    UI --> Store
    UI --> Repo
    Repo --> Domain
    Repo -->|SQL via plugin bindings| SQLPlugin
    SQLPlugin --> Core
    Core --> FS
    Capabilities --- Core

    SQLite[("SQLite DB file<br/>nexanote.db")]
    Attachments["Attachments directory"]
    FS --- SQLite
    FS --- Attachments
```

## Tauri Frontend and Rust Boundary

- The Rust side (`src-tauri/`) is kept minimal: window setup, plugin
  registration (SQL plugin, and later dialog/fs plugins as needed), and a
  narrow, explicit set of Tauri **capabilities** (permissions) granted to the
  webview.
- All application logic — page CRUD, search, migrations orchestration —
  lives in TypeScript. Rust is not used to hand-write business logic in
  Phase 1; it is the secure host that the SQL plugin and filesystem access
  run through.
- The frontend never talks to the OS directly. All filesystem/database
  access goes through Tauri plugin APIs, which enforce the capability
  allowlist declared in `src-tauri/capabilities/`.

## React Application Layers

From the UI outward to storage:

1. **Presentation (components)** — `src/components/`, `src/routes/` (or
   `src/pages/` for view-level components). Pure rendering + user
   interaction. No SQL, no direct file I/O.
2. **State**
   - **Zustand** — transient UI state only: sidebar collapsed/expanded,
     current selection, modal open/closed, drag state. Never the source of
     truth for persisted data.
   - **Server-state-like data** (pages, trees, search results) is fetched
     from the repository layer on demand / via a thin data-loading hook and
     kept only as a cache, not as authoritative state.
3. **Domain layer** — `src/domain/`. TypeScript types/interfaces for
   entities (Page, Attachment, etc.), Zod schemas for validating anything
   crossing a boundary (DB rows, imported files, IPC payloads).
4. **Repository / service layer** — `src/repositories/` (or `src/data/`).
   The only place SQL text lives. Exposes typed async functions
   (`createPage`, `movePage`, `softDeletePage`, ...). Wraps multi-step writes
   in transactions.
5. **Persistence** — SQLite, accessed exclusively through
   `@tauri-apps/plugin-sql`.

## Domain Layer

The domain layer defines entities independent of how they are stored or
rendered: `Page`, `PageContent`, `PageVersion`, `Attachment`, `TrashEntry`,
etc. Zod schemas double as runtime validators and TypeScript type sources
(`z.infer<...>`) so validation and typing never drift apart. Domain code has
no dependency on React or Tauri APIs, which keeps it unit-testable in plain
Vitest.

## Repository Layer

- One repository module per aggregate (e.g. `pageRepository.ts`,
  `attachmentRepository.ts`, `trashRepository.ts`).
- Repositories are the only modules allowed to import the SQL plugin client
  and write SQL strings.
- Repositories validate outgoing data with Zod before returning it to
  callers, so a malformed row can never silently propagate into the UI as
  `any`.
- Repositories are responsible for transactions on multi-step operations
  (e.g. "move page" = update `parent_id` + reindex `sort_order` in one
  transaction).

## SQLite Persistence Layer

- SQLite is the single source of truth for all persisted application data.
- Accessed through the official `@tauri-apps/plugin-sql` plugin (bundled
  SQLite driver) for every single-statement read/write. **Phase A
  exception**: two page mutations that must write more than one row
  atomically (`createPage`, `restorePage`) go through a narrow, dedicated
  Rust transactional boundary (`src-tauri/src/db.rs`) instead — see
  [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md) for the full
  rationale, inventory, and why `@tauri-apps/plugin-sql`'s pooled
  connection cannot structurally guarantee multi-statement atomicity. This
  does not reopen the door to a general hand-rolled Rust command layer —
  every other repository operation stays on the SQL plugin, and the two
  Rust commands added are as narrowly typed as Phase 2C1's attachment
  commands, never a generic `execute_sql`.
- Schema changes are only made through numbered migration files, applied by
  a migration runner at app startup (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)).
- Full-text search is implemented with a SQLite FTS5 virtual table kept in
  sync with page content via the repository layer (not ad hoc triggers, to
  keep behavior visible and testable — triggers may be reconsidered later as
  an ADR). **Not yet implemented** — Phase 2A only populates
  `page_contents.plain_text` on save; no FTS5 table or search UI exists yet.
- **Exception, Phase 2A**: migration `0002_page_content_touch_trigger` adds
  one narrow SQLite trigger (`page_contents` → cascades `pages.updated_at`)
  for a different reason than FTS5 sync would be: keeping `savePageContent`
  a single `execute()` call given `@tauri-apps/plugin-sql`'s connection-pool
  behavior (see "Runtime Diagnostics" below and
  docs/EDITOR_ARCHITECTURE.md "Save Concurrency and Atomicity"). This one
  trigger is a deliberate, documented, narrowly-scoped exception — it does
  not reopen the door to triggers generally; FTS5 sync, when implemented,
  should still default to the repository-layer approach above unless a
  similarly specific reason applies.

### `SqlDriver` abstraction (implemented in Phase 1A)

The Tauri SQL plugin only functions inside a running Tauri webview — it
talks to SQLite over IPC to the Rust host. Repository and migration tests
run under Node via Vitest, where that IPC bridge doesn't exist. Rather than
mock SQL in tests (which the testing strategy explicitly rules out), all SQL
access goes through a narrow `SqlDriver` interface
(`src/db/sqlDriver.ts`: `execute`, `select`, `close`), with two real
implementations:

- `TauriSqlDriver` (`src/db/tauriSqlDriver.ts`) — production, wraps
  `@tauri-apps/plugin-sql`.
- `NodeSqliteDriver` (`src/db/testing/nodeSqliteDriver.ts`) — test-only,
  wraps Node's built-in `node:sqlite` (real SQLite, no Tauri runtime
  required, no extra dependency).

Migrations and repository SQL are written once, as individual (non-batched)
SQL statements, and run unchanged against either driver. This means
repository tests exercise real SQLite semantics (foreign keys, recursive
CTEs, transactions), not a mock — see docs/TESTING_STRATEGY.md.

## File Storage Layer

- A dedicated `attachments/` subtree inside the app data directory holds all
  imported files, copied in (never referenced by original absolute path).
- SQLite stores only paths relative to the app data directory.
- See [FILE_STORAGE.md](FILE_STORAGE.md) for full layout and rules.

## Search Architecture

- SQLite FTS5 virtual table (`search_index`) stores denormalized searchable
  plain text per page (title + flattened block text), separate from the
  versioned rich-text JSON.
- The repository layer updates the FTS5 row whenever page content is saved
  (debounced autosave writes both the JSON content and the plain-text index
  in the same transaction).
- Search queries hit FTS5 directly; the domain/UI layer never scans page
  content manually.

## State Management Rules

- **Zustand = ephemeral UI state only.** Anything that must survive an app
  restart does not belong in a Zustand store as its source of truth.
- **SQLite = durable source of truth** for document data (pages, content,
  versions, attachments, backups). React/Zustand state is always a
  read-through cache of what's in SQLite, refreshed via repository calls.
- **`localStorage` = durable source of truth for device-local UI
  preferences that are not document data** — theme (`src/lib/theme.ts`,
  Phase D.1) and workspace preferences (`src/settings/`, Phase D.2: font
  size, page width, sidebar collapsed, breadcrumbs, spellcheck, motion).
  These are still backed by their own Zustand stores for React
  ergonomics, but the store's initial state is read synchronously from
  `localStorage` at module load (not `false`/empty defaults), and every
  setter writes through immediately — so the Zustand store is a thin
  reactive wrapper, not the source of truth, for these two cases
  specifically. They deliberately never touch SQLite: a backup restore or
  a fresh install on another machine should not carry another device's
  font-size choice along.
- Components subscribe to repository-returned data via hooks
  (`usePage(id)`, `usePageTree()`), not by reaching into global mutable
  state.

## Error Handling Strategy

- Repository functions surface typed errors (a small `Result`-like
  discriminated union or thrown typed `AppError` subclasses) rather than
  letting raw SQL/plugin errors leak to the UI.
- UI layers render explicit loading / empty / error states per view (never
  silently swallow a failed load).
- Unexpected errors are caught at a top-level React error boundary and
  logged locally (see Logging strategy); the app must not crash to a blank
  window.

## Logging Strategy

- Local-only logging (no remote log shipping, ever).
- Development: console logging is acceptable.
- A lightweight local log file under the app data directory
  (`logs/nexanote.log`) is planned for diagnosing issues on a user's
  machine, rotated/size-capped, containing no sensitive file contents by
  default.
- Logging must never include full note content or attachment bytes.

## Backup and Recovery Approach

**Implemented as of Phase C** — see
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) and
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) for the
full designs. Summary:

- **Page-level version history**: automatic and manual snapshots of a
  page's title+content, with a guarded restore flow and an automatic
  `before_restore` undo-safety snapshot.
- **Crash/interrupted-session recovery**: a fast-debounced, single-row
  draft per page, detected on next load and restorable/discardable via a
  non-blocking banner.
- **Manual, on-demand local backup**: a single-file `.nexabackup` archive
  (ZIP, `Stored`/uncompressed) containing a consistent SQLite snapshot (via
  SQLite's own online backup API, not a naive file copy) and every
  referenced attachment file, stored under `backups/` inside the app data
  directory (see [FILE_STORAGE.md](FILE_STORAGE.md)). Structurally and
  cryptographically verifiable (`PRAGMA integrity_check`, hash comparison,
  archive-entry traversal/symlink rejection) via a re-runnable "Verify"
  action.
- **Backup restore is not implemented** — creation and verification are the
  complete, safe subset shipped in this phase; see
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#known-limitations) for
  why.
- Trash (soft delete) remains the first line of recovery for accidental
  deletes; version history/recovery drafts/backups are the second and
  third lines for content-level and catastrophic issues respectively.

## Application Data Directory Structure

```
~/Library/Application Support/com.onurusalan.nexanote/
├── nexanote.db
├── nexanote.db-wal
├── nexanote.db-shm
├── attachments/
│   └── <uuid-prefixed subdirs>/...
├── thumbnails/
├── backups/
│   └── <uuid>.nexabackup       (Phase C — see BACKUP_AND_RECOVERY.md)
├── exports/
├── tmp/
└── logs/
    └── nexanote.log
```

Full detail in [FILE_STORAGE.md](FILE_STORAGE.md).

## UI Application Layer (Phase 1B)

Between React components and the `PageRepository`, Phase 1B adds a thin
application layer so components never touch SQL or the Tauri SQL plugin
directly:

- **`RepositoryProvider`** (`src/app/RepositoryContext.tsx`) owns the
  database bootstrap lifecycle (`initializing → ready | failed`), calling
  `getDb()` exactly once and constructing the `PageRepository` from the
  resulting driver. It accepts an optional `repository` prop that, when
  present, skips the real bootstrap entirely — the mechanism that lets
  tests inject a repository backed by a temp SQLite file (or a stub) without
  ever touching `getDb()` / the Tauri plugin / the user's real database.
- **`AppBootstrap`** (`src/app/AppBootstrap.tsx`) is the single gate that
  renders the rest of the app only once the repository is `"ready"`,
  showing a restrained initializing screen or a safe startup error
  otherwise. No route, hook, or component queries pages before this gate
  passes.
- **`usePageRepository()`** is the only way components/hooks obtain the
  repository; it throws if called outside a ready `RepositoryProvider`,
  which would only happen from a programming error (a component rendered
  outside `AppBootstrap`'s ready branch).
- Data-loading hooks (`src/hooks/usePageTree.ts`, `useFavorites.ts`,
  `useRecentPages.ts`, `usePage.ts`, `useCreatePage.ts`) sit between
  components and the repository: they call repository methods, track
  loading/success/error state, and hand components typed domain entities
  (`Page`, `PageTreeNode`) — never raw SQLite rows.

## Routing (Phase 1B)

Two routes: `/` (home) and `/page/:pageId`. Uses React Router's
`HashRouter` (`src/app/AppRouter.tsx`), not `BrowserRouter`: Tauri serves
the built app from a custom asset protocol in production with no
server-side history-API fallback for arbitrary paths, so a path-based
router risks breaking on a hard reload of a non-root route. Hash routing
(`#/page/<uuid>`) needs no server configuration and works identically in
`tauri dev` and a packaged build. The route param (`pageId`) is the single
source of truth for the selected page — no component keeps a parallel
"selected page" piece of local state.

The route tree itself (`src/app/AppRoutes.tsx`) is factored out from the
`HashRouter` wrapper so tests can mount it inside a `MemoryRouter` with
controlled `initialEntries` instead of exercising real browser hash
navigation.

## Page Management UI (Phase 1C)

Phase 1C completes page management: rename, favorite/unfavorite, move to
Trash, a Trash view, and restore. Key decisions:

- **Rename interaction policy**: inline editing (`EditablePageTitle`,
  `src/components/pageHeader/EditablePageTitle.tsx`), not a modal. Enter
  saves; Escape cancels and reverts to the persisted title; **losing focus
  (blur) also cancels**, the same as Escape. This was chosen over
  "blur saves" because it's simpler to reason about and test — exactly one
  action saves (Enter) — and never produces a surprise write from an
  incidental click elsewhere. A `suppressBlurCancelRef` guards against the
  browser firing a spurious `blur` event as a side effect of the input
  unmounting right after a successful Enter-triggered save.
- **Favorite persistence through Trash**: trashing a favorited page does
  **not** delete its `favorites` row — `PageRepository.listFavorites`
  already excludes trashed pages by filtering `is_trashed = 0` in its join
  (unchanged since Phase 1A), so the favorite is simply hidden while
  trashed and reappears automatically once the page is restored, with no
  extra bookkeeping. See docs/DATABASE_SCHEMA.md "Favorite persistence
  through Trash" for the repository-level detail.
- **Trash route architecture**: `/trash` is a sibling route to `/` and
  `/page/:pageId`, still wrapped by the same `AppShell` (so the sidebar,
  right panel, and toast region persist across it). `TrashView`
  (`src/views/TrashView.tsx`) uses `useTrashedPages`, which calls
  `PageRepository.listTrashedPages()` (a flat, deterministically-ordered
  list) and groups it into root/descendant trees client-side via the pure
  function `buildTrashTree` (`src/lib/pageTreeUtils.ts`) — see
  docs/DATABASE_SCHEMA.md for why grouping happens in the application layer
  rather than a second SQL tree-building method.
- **Move-to-Trash confirmation**: a hand-built modal
  (`src/components/ui/ConfirmationDialog.tsx`), not the native `<dialog>`
  element — jsdom's `showModal()` support is unreliable, and this needed to
  be reliably testable. It manages focus manually: focuses itself on open,
  traps Tab/Shift+Tab within its own controls, closes on Escape or a
  backdrop click, and returns focus to the control that opened it on
  cancel. Copy is deliberately careful to say "not permanent deletion" and
  mention that nested pages move too (cascade), never describing Trash as
  permanent.
- **Post-trash navigation**: after a successful trash from the page
  header, the app navigates to `/`. A trashed/not-found/invalid page
  visited directly (typed URL, reload, or a stale link) renders the same
  "unavailable" state in the main view (with "Go to Trash"/"Go home"
  actions) regardless of *how* the route got there — Phase 1C deliberately
  uses one code path for both "you just trashed the page you were on" and
  "you navigated to an already-trashed page" rather than trying to
  auto-redirect only in the first case, since in this app's actual UI
  surface, trashing only ever happens from the currently-open page's own
  header (there is no tree-item trash action in Phase 1C — see
  docs/PHASE_1_PLAN.md), so the two cases are rarely distinguishable in
  practice anyway.
- **Restore navigation policy**: after a successful restore from the Trash
  view, the app navigates directly to the restored page
  (`useRestorePage`'s return value is the restored `Page`, used immediately
  — no extra fetch).
- **Feedback mechanism**: a small local toast system
  (`src/state/feedbackStore.ts` + `src/components/ui/FeedbackRegion.tsx`),
  not a third-party notification library. Mutation hooks
  (`useRenamePage`, `useFavoriteToggle`, `useTrashPage`, `useRestorePage`)
  push a message on both success and failure. Success messages auto-dismiss
  after 4 seconds; errors stay until manually dismissed. Each message is
  its own `status`/`alert` live region (not one shared region), so rapid
  successive actions announce distinctly instead of overwriting each other.
- **Page-management control surface**: kept in the selected-page header
  (`PageHeaderActions`, `EditablePageTitle`) rather than duplicated on every
  page-tree item, per the explicit allowance in docs/PHASE_1_PLAN.md — this
  significantly reduces UI/test surface while remaining fully discoverable
  (the page you're viewing always has its own management controls visible,
  not hover-gated).

## Block Editor (Phase 2A, polished in Phase 2B, local images in Phase 2C1)

`PageView`'s Phase 1 "block editor arrives later" placeholder is gone —
`/page/:pageId` now renders a real BlockNote-based editor once the page's
content has loaded. This intentionally does **not** use the
`dataVersionStore` counters below: a content save doesn't bump
`treeVersion`/`favoritesVersion`/`recentVersion`/`trashVersion` (a page's
body content doesn't affect any of those), and `currentPageVersion` is
deliberately not bumped either, for the same "would immediately
re-trigger a fetch loop" reason `recordRecentPage` avoids it — the editor
already holds the current in-memory document; there is nothing for a
version-bumped refetch to usefully do besides risk clobbering unsaved
local state. Full detail — schema versioning, stored format, autosave,
concurrency, lifecycle, error handling, supported blocks, and Phase 2B's
keyboard-bug fix, block side menu, code block languages, link safety, and
page-width mode — is in docs/EDITOR_ARCHITECTURE.md, not duplicated here.

**Phase 2C1** added a second repository, `AttachmentRepository`
(`src/repositories/attachmentRepository.ts`), following the exact same
pattern as `PageRepository` — SQLite-only, no filesystem code — provided
through `RepositoryContext` alongside `PageRepository` via a new
`useAttachmentRepository()` hook. Actual attachment file I/O lives
entirely in Rust (`src-tauri/src/attachments.rs`); see
docs/ATTACHMENT_ARCHITECTURE.md for the full design (not duplicated
here).

**Phase B** generalized `AttachmentRepository`/`attachments.rs` (still
one repository, one Rust module — not split per kind) to also cover PDF
and generic-file attachments, and added a local, lazily-loaded PDF.js
viewer (`src/lib/pdf/**`, `src/lib/blocks/pdfBlock.tsx`,
`genericFileBlock.tsx`). Full design in
docs/PDF_ARCHITECTURE.md (not duplicated here).

**A later session** added a fourth repository, `TranscriptRepository`
(`src/repositories/transcriptRepository.ts`), following the same
Rust-command-only pattern `BackupRepository` uses (no `SqlDriver`
fallback), provided through `RepositoryContext` via
`useTranscriptRepository()`. Its Rust side is a separate module
(`src-tauri/src/speech.rs`) backed by a native Swift bridge
(`src-tauri/native/SpeechBridge.swift`), not part of `attachments.rs` —
it only *reads* an attachment's resolved file path from that module
(`resolve_attachment_path`), it doesn't perform attachment I/O itself.
Full design in docs/NATIVE_SPEECH_BRIDGE.md and
docs/OFFLINE_AUDIO_TRANSCRIPTION.md (not duplicated here).

**Phase 2B Tailwind note**: `src/App.css` gained two `@source` directives
telling Tailwind v4 to also scan `@blocknote/shadcn`'s and
`@blocknote/react`'s own source for utility classes — required because
Tailwind's default content detection never scans `node_modules`, which
was the root cause of a real bug (see docs/EDITOR_ARCHITECTURE.md
"Slash-Menu Keyboard Bug"). Any future pre-styled third-party component
library integrated into NexaNote should be checked for the same class of
issue if its interactive states appear visually broken despite correct
underlying behavior.

## Data Refresh Strategy (Phase 1B, extended in Phase 1C)

NexaNote is single-user and fully local, so there is no need for a
server-state library, cache invalidation keys, or polling. Five small
Zustand counters (`src/state/dataVersionStore.ts`) coordinate refetching —
one per data family, not one broad counter, so a mutation only ever
triggers the refetches it actually affects:

- **`treeVersion`** — the sidebar page tree. Bumped by createPage,
  renamePage, movePageToTrash, restorePage.
- **`favoritesVersion`** — the favorites list *and* any single page's
  favorite status. `useIsFavorite` reuses this same counter (both are
  driven by the same `favorites` table) rather than adding a sixth one.
  Bumped by addFavorite, removeFavorite, renamePage, movePageToTrash,
  restorePage.
- **`recentVersion`** — the recent-pages list. Bumped by recordRecentPage,
  renamePage, movePageToTrash, restorePage.
- **`trashVersion`** — the Trash view. Bumped by movePageToTrash,
  restorePage.
- **`currentPageVersion`** — tells `usePage` to re-fetch the *currently
  displayed* page specifically (not on every rerender — only when this
  counter changes). Bumped by renamePage, movePageToTrash, restorePage, so
  a rename updates the open page's own title without navigating, and a
  trash/restore affecting the open page (from any UI path) is noticed.
  Deliberately **not** bumped by recordRecentPage — `usePage` calls
  `recordRecentPage` after a successful fetch, so if this counter were
  bumped by that same call and `usePage` depended on it, that would
  immediately re-trigger the fetch → record → bump cycle forever. See
  `src/hooks/usePage.ts`.

### Mutation → refresh mapping

| Mutation | treeVersion | favoritesVersion | recentVersion | trashVersion | currentPageVersion |
|---|---|---|---|---|---|
| createPage | ✓ | | | | |
| renamePage | ✓ | ✓ | ✓ | | ✓ |
| addFavorite / removeFavorite | | ✓ | | | |
| movePageToTrash | ✓ | ✓ | ✓ | ✓ | ✓ |
| restorePage | ✓ | ✓ | ✓ | ✓ | ✓ |
| recordRecentPage | | | ✓ | | |
| restorePageVersion / restoreRecoveryDraft (Phase C) | ✓ | | | | ✓ |

- `usePage` guards against calling `recordRecentPage` more than once per
  successful page load with a `useRef` (not just `isCreating`-style state),
  so React re-renders — including React 18/19 StrictMode's intentional
  double-invocation of effects in development — don't produce duplicate
  "recently opened" writes (the repository's `ON CONFLICT` upsert already
  makes this safe at the SQL level; the ref avoids the redundant call in
  the first place). A `currentPageVersion`-triggered refetch of the same
  `pageId` correctly skips `recordRecentPage` again, for the same reason.
- **Phase C addition — content-only refresh**: `usePageContent` gained an
  optional `reloadToken` parameter (default `0`, so every pre-existing
  caller is unaffected) — bumping it forces a refetch without a `pageId`
  change. A version/recovery restore changes canonical `page_contents`
  underneath the currently-open page without changing which page is open,
  so `treeVersion`/`currentPageVersion` alone (which only refresh
  title/tree, not body content) aren't sufficient; `PageView` also tracks a
  local `contentRefreshToken`, included in `PageBody`'s React `key`, so a
  restore forces a full remount (fresh content fetch, fresh
  `BlockNoteEditor`, fresh autosave controller) rather than any live-patch
  of the mounted editor. See
  [VERSION_HISTORY_ARCHITECTURE.md#restore-flow](VERSION_HISTORY_ARCHITECTURE.md#restore-flow).
- **Single fetch per page view**: `PageView` owns the one `usePage` call
  for the currently routed page and publishes the *full* load state
  (loading/ready/unavailable, not just the successful `Page`) into
  `CurrentPageContext` (`src/app/CurrentPageContext.tsx`); `RightContextPanel`
  reads from that context instead of calling `usePage` a second time. This
  was a deliberate fix during Phase 1B — an earlier draft had both
  components independently call `usePage`, which fetched the page twice
  and recorded it as "recently opened" twice per visit. Phase 1C extended
  the shared context from "just the successful `Page`" to the full state
  spectrum specifically so `RightContextPanel` can render its own
  not-found/trashed/error states instead of an indefinite loading skeleton
  when the fetch fails — see "Right Context Panel" below.
- **Accepted minor inefficiency**: `currentPageVersion` is global, not
  scoped to a specific page id, so a trash/restore/rename anywhere in the
  app causes the *currently open* page (if any) to refetch even when it
  wasn't the page mutated. For a single local user, this is one cheap
  extra SQLite read, not a correctness problem, and was judged simpler
  than plumbing a per-page-id invalidation signal for Phase 1C's scope.
- **Stale data**: because this is a single local writer (the app itself,
  not a multi-client server), there is no cross-client staleness to
  reconcile — every mutation path that changes what a hook reads bumps the
  matching version counter(s) itself, so "staleness" only exists between
  the moment of a successful write and the next render, which is
  effectively instant.
- No component polls the database on an interval.

### Right Context Panel (fixed in Phase 1C)

Phase 1B's `RightContextPanel` only read the successfully-loaded `Page`
from `CurrentPageContext`, so if the selected page failed to load (not
found, trashed, invalid id, or a generic error), the panel had nothing to
render and stayed on an indefinite loading skeleton — a known, documented
limitation.

Phase 1C fixed this by widening `CurrentPageContext`'s shared value from
`Page | null` to a `CurrentPageState` union
(`"none" | "loading" | "ready" | "unavailable"`) that mirrors `usePage`'s
own `PageLoadState`. `PageView` translates its `usePage` result into this
shape on every change; `RightContextPanel` switches on it directly, so it
now renders the same not-found/trashed/invalid-id/generic-error messaging
PageView shows in the main content area — without a second `usePage` call
(still exactly one fetch per page view).

## Runtime Diagnostics — Phase 1 Hotfix Investigation (Part 1: capability check)

> **Correction**: this section's conclusion — that there was nothing to
> fix — was **incomplete**. A follow-up report showed "New page" still
> failing through the real UI even after this investigation, with the
> stale-build explanation offered below ruled out. See "Part 2" further
> down for the actual root cause (a `@tauri-apps/plugin-sql` connection-pool
> issue, not a capability problem) and the real fix. This section is kept
> as-is, uncorrected in place, because the capability-configuration finding
> itself was accurate — it just wasn't the whole story.

A user report described real application behavior after Phase 1C: the app
starts, the empty workspace and sidebar render, reads work, but clicking
"New page" shows "Something went wrong accessing the local database." The
suspected cause was a missing `sql:allow-execute` capability permission
(reads use `sql:default`'s `allow-select`; writes need the separate
`allow-execute` permission — see `tauri-plugin-sql`'s
`permissions/default.toml`, which only grants
`["allow-close", "allow-load", "allow-select"]` by default).

**Why the existing 179 automated tests didn't catch this class of bug**:
repository tests (`src/repositories/__tests__/pageRepository.test.ts`) run
against `NodeSqliteDriver` (`src/db/testing/nodeSqliteDriver.ts`), a
direct Node `node:sqlite` binding used specifically because the real
`TauriSqlDriver` requires a running Tauri webview's IPC bridge
(`window.__TAURI_INTERNALS__`), which doesn't exist under Vitest/Node —
see docs/TESTING_STRATEGY.md and docs/ARCHITECTURE.md "`SqlDriver`
abstraction". That's precisely what makes fast, isolated repository tests
possible, but it also means **no automated test in this project exercises
Tauri's capability/ACL enforcement** — a capability misconfiguration is
invisible to `npm run test` by construction, only reproducible through the
real Tauri runtime.

**Investigation finding**: inspecting
`src-tauri/capabilities/default.json` showed `sql:default` and
`sql:allow-execute` were **already both present** — confirmed via `git
log` to have been added in the very first commit that registered the SQL
plugin (`b5f6392`, Phase 1A), so every build since has included them. To
verify this empirically rather than trust static inspection alone, a
temporary, dev-only diagnostic was added (per the hotfix's own
instructions — investigation-only, removed before committing) that ran
three escalating real-runtime write probes through the actual
`tauri dev` process: (1) a raw multi-statement write sequence, (2) the
exact `BEGIN`/multi-`execute()`/`COMMIT` transaction pattern
`withTransaction` uses, with a `NULL` bind value, and (3) the literal
`createPageRepository(driver).createPage(...)` call a "New page" click
makes. All three passed, including against a completely fresh (moved-aside
and recreated) app data directory simulating a genuine first run. This
confirms the capability configuration in the current codebase is correct
and functional — **no capability file change was needed or made**.

**Most likely explanation for the original report**: a stale build
artifact (an old `.app`/`.dmg` or `target/release` binary compiled before
`sql:allow-execute` was added, or from a different working copy) being
exercised rather than the current source. `npm run tauri build` was
re-run clean as part of this hotfix regardless, so any such stale artifact
is superseded.

**Regression prevention added**: `src/app/__tests__/tauriCapabilities.test.ts`
statically validates `src-tauri/capabilities/default.json` — targets the
`main` window, grants `sql:default`, `sql:allow-execute`, and
`core:default`, has no unexpected broad `fs:`/`shell:`/`http:`/`process:`/
`os:` permissions, and has no duplicate entries. This is explicitly a
regression guard against someone *editing* the capability file and
accidentally dropping a required permission — it is **not** a substitute
for real runtime verification, which only the actual Tauri process can
provide (documented above).

**Diagnostics improvement**: `logDevError` (`src/lib/errorMessages.ts`)
now logs an `operation=` and `category=` alongside the domain error code,
and — dev console only, never surfaced to the user via `toUserMessage` —
the underlying `cause` message when one is attached. A cause message
matching permission/capability-flavored wording (`not allowed`,
`permission`, `forbidden`, `denied`, `capability`, `acl`) is classified as
`category=database_permission_error` instead of the generic
`database_error`, so a future real capability regression is immediately
identifiable in development logs by category, without exposing SQL text,
paths, or stack traces in the visible UI.

## Runtime Diagnostics — Phase 1 Hotfix Investigation (Part 2: the real bug)

**The user report was correct and the bug was real.** Part 1's isolated
write probes (single statements; the exact `BEGIN`/multi-`execute()`/
`COMMIT` pattern; even the literal `createPageRepository(driver).createPage()`
call) all passed because they ran essentially alone, immediately after
`initialize()`, before any other part of the app had mounted and started
issuing concurrent queries. They were not a faithful reproduction of a
real "click New Page" — that happens *after* the app has fully booted, with
the sidebar's `usePageTree`/`useFavorites`/`useRecentPages` hooks already
mounted and issuing their own reads.

### Reproducing it for real

A temporary, dev-only harness (`NewPageDiagnosticHarness`, removed before
committing) was mounted inside the real `AppShell` — sharing the exact same
`RepositoryProvider`, `React.StrictMode`, and router context as the real
Sidebar "New page" button — and called the real `useCreatePage` hook from
a real mounted component on startup. Webview `console.log`/`console.error`
is **not** forwarded to the `tauri dev` terminal (verified empirically: an
existing `console.info` in the migration runner never appeared in earlier
session logs), so a temporary `diagnostic_log` Tauri command relayed
messages via `println!` instead. This reproduced the exact reported
failure on the first try:

```
[useCreatePage] repository.createPage() REJECTED name=DatabaseError
code=DATABASE_ERROR message="Unexpected database error"
cause="error returned from database: (code: 1) cannot commit - no
transaction is active"
```

### Root cause

`@tauri-apps/plugin-sql`'s Rust implementation (`tauri-plugin-sql` v2.4.0,
`wrapper.rs`) opens SQLite via `sqlx::Pool::connect(...)` — a real
connection pool (sqlx's default `max_connections` is 10) — and every
`execute()`/`select()` IPC call independently does `pool.execute(query)` /
`pool.fetch_all(query)`, acquiring *whatever connection the pool hands
back* for that one call. There is no session/connection affinity across
separate calls, and the plugin exposes no way to configure pool size (not
via its Rust `Builder` API, not via `tauri.conf.json` plugin config, not
via the `sqlite:` connection URL).

`withTransaction` (`src/db/transaction.ts`) manages a transaction as
**separate** `BEGIN`, statement(s), and `COMMIT`/`ROLLBACK` calls — each
its own IPC round trip, hence its own independent pool checkout. Under
real concurrent load (the sidebar's read hooks firing `SELECT`s at the
same time `createPage`'s transaction is in flight), the pool can hand
`BEGIN` to connection A, an `INSERT` to connection B, and `COMMIT` to
connection C — C never received a `BEGIN`, so `COMMIT` fails with exactly
the observed error. This also means `applySafetyPragmas`
(`PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout`) — all
per-connection settings — could be silently missing on some pooled
connections entirely, a second latent consequence of the same root cause.

Multiple further checks (documented in the investigation, not reproduced
here) directly confirmed this exact mechanism, including that `sqlx::query()`
does not support batching multiple statements into one `execute()` call
for SQLite (ruling out "send the whole transaction as one call" as a fix).

### Why nothing earlier caught it

- **Node repository tests** use `NodeSqliteDriver` (`node:sqlite`), which
  is inherently a single, synchronous connection — the connection-pool
  behavior this bug depends on cannot exist there. This is an accepted,
  documented trade-off of that testing strategy (see
  docs/TESTING_STRATEGY.md), not an oversight, but it does mean this whole
  class of bug is structurally invisible to `npm run test`.
- **Part 1's isolated probes** didn't run under real concurrency — no
  other component was mounted and issuing competing queries, so the pool
  never had a reason to hand out more than one connection, and everything
  happened to land on the same one.
- **The direct `createPageRepository(driver).createPage()` diagnostic
  call in Part 1** suffered the same limitation: called once, in
  isolation, immediately after driver setup.

### The fix

`src/db/callQueue.ts` (new) — a small `CallQueue` class serializing async
operations so no two ever run concurrently on the same queue (strict FIFO,
a rejection doesn't block subsequent operations). `TauriSqlDriver`
(`src/db/tauriSqlDriver.ts`) now routes every `execute()`/`select()`/
`close()` call through one `CallQueue` instance. With no more than one
call ever in flight, the underlying pool's idle-connection reuse never has
a reason to open a second physical connection under this app's actual
(single local user, no true parallelism) workload — so `BEGIN`, its
statements, and `COMMIT` reliably land on the same connection, and the
pragmas applied at startup reliably apply to the connection everything
else subsequently uses. This restores the "single, unshared connection"
behavior `src/db/transaction.ts` already documented and assumed, without
changing the `SqlDriver` interface or any repository/migration code.
`NodeSqliteDriver` is untouched — it never had this problem.

Verified through the real UI chain (harness) across multiple runs: create
→ navigate → re-read root pages all succeeded consistently after the fix,
with zero "cannot commit" failures, versus 100% failure before it.

**Phase A note**: `CallQueue` fixes this by making the pool's
idle-connection reuse *very likely* under this app's actual workload — it
was not, and was never claimed to be, a structural guarantee that
sequential IPC calls land on the same physical pooled connection. Phase A
("Harden NexaNote transactional persistence") closes that remaining gap
for the two page mutations where it could actually corrupt multi-table
state (`createPage`, `restorePage`) by moving them off the pool entirely
onto a dedicated Rust-held connection — see
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md). `CallQueue`
itself is unchanged and still exactly right for every single-statement
operation.

### A test-methodology footnote, not a product bug

The harness's own cleanup (deleting its test-created page via raw SQL
after each run) sometimes appeared to "succeed" (correct `rowsAffected`,
an immediate re-read confirming the row gone) but the row would reappear
if the dev process was then killed abruptly (`pkill`/`SIGTERM` sent
directly to the OS process) rather than exited normally. `tauri-plugin-sql`
only checkpoints/closes its pool on Tauri's `RunEvent::Exit` (normal window
close / Cmd+Q / graceful quit) — an abrupt `pkill` bypasses that handler
entirely, so a WAL checkpoint may not complete. This is an artifact of
using `pkill` for fast iteration during investigation, not a defect in the
shipped fix or something a real user would trigger (nobody `SIGTERM`s
their own running app mid-session). Any orphaned rows this created during
investigation were manually inspected, backed up, and removed via a
read-only `sqlite3` CLI session with the app not running (never done
programmatically, never done by resetting/deleting the database file
itself). No user data was ever at risk — this project's dev database had
no real content, only artifacts from this and prior investigation
sessions.

## Architecture Decision Records to Create Later

ADRs are not written yet (out of scope for Step 1) but should be created
once Phase 1 implementation begins, covering:

- ADR-0001: Why `@tauri-apps/plugin-sql` over hand-written Rust SQLite commands.
- ADR-0002: FTS5 sync strategy (explicit repository writes vs. SQL triggers).
- ADR-0003: UUID generation strategy (client-side JS UUID vs. SQLite extension).
- ADR-0004: Page content versioning strategy (full snapshots vs. diffs) for `page_versions`.
- ADR-0005: Migration runner design (custom vs. a library) and rollback policy.
  **Partially resolved by Phase 1A**: a small custom runner was
  implemented (`src/db/migrationRunner.ts`) rather than adopting a
  third-party migration library, to keep the dependency surface minimal and
  because Phase 1A's needs (ordered, tracked, idempotent, transactional
  migrations) are simple enough not to justify one. A full ADR write-up
  is still pending; rollback (down-migrations) remains out of scope.
- ADR-0006: Soft-delete (Trash) data model and permanent-purge policy.
  **Trash cascade policy decided in Phase 1A**: trashing a page cascades to
  all of its descendants, and restoring a page cascades restoration to that
  same subtree (see docs/PHASE_1_PLAN.md "Trash and Restore Policy").
  Permanent purge is still not implemented.
- ADR-0007: Optional application lock and optional local encryption approach.
