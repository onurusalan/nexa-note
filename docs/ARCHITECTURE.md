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
  SQLite driver), not a hand-rolled Rust command layer, unless a future
  phase proves the plugin insufficient.
- Schema changes are only made through numbered migration files, applied by
  a migration runner at app startup (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)).
- Full-text search is implemented with a SQLite FTS5 virtual table kept in
  sync with page content via the repository layer (not ad hoc triggers, to
  keep behavior visible and testable — triggers may be reconsidered later as
  an ADR).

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
- **SQLite = durable source of truth.** React/Zustand state is always a
  read-through cache of what's in SQLite, refreshed via repository calls.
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

- Manual, on-demand local backup: copy the SQLite database file and the
  attachments directory into a timestamped folder under a `backups/`
  directory inside the app data directory (see [FILE_STORAGE.md](FILE_STORAGE.md)).
- Restore reverses this: replace the live database and attachments with a
  chosen backup, after validating the backup's integrity.
- Trash (soft delete) is the first line of recovery for accidental deletes;
  full backup/restore is the second line for catastrophic issues. Trash is
  in scope for Phase 1; full backup/restore tooling is a later phase (see
  [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)).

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
│   └── <timestamp>/
├── exports/
├── tmp/
└── logs/
    └── nexanote.log
```

Full detail in [FILE_STORAGE.md](FILE_STORAGE.md).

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
