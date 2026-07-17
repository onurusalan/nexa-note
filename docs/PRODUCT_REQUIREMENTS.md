# NexaNote — Product Requirements

## Product Vision

NexaNote is a private, single-user, Notion-style desktop knowledge management
application for macOS. It lets one person capture notes, organize hierarchical
pages, manage lightweight structured data, and search everything they have
written — entirely on their own machine, with no account, no cloud service,
and no dependency on network connectivity.

NexaNote exists because the user wants Notion-like ergonomics (nested pages,
rich text blocks, simple databases, calendars) without handing their personal
notes to a third-party server.

## Target User

A single technical user (the application owner) running macOS, who wants a
personal knowledge base for notes, tasks, reference material, and light
project tracking. There is no multi-tenant, team, or collaboration use case
in scope. There is exactly one local user account and no login system.

## Main Use Cases

- Capture free-form notes as rich-text pages.
- Organize notes into an arbitrarily deep tree of parent/child pages.
- Attach files (images, PDFs, documents) to pages.
- View PDFs inline without leaving the app.
- Maintain simple structured "database" pages (table/board/list/gallery/calendar views).
- Search across all page titles and content instantly, offline.
- Mark pages as favorites and see recently visited pages.
- Recover accidentally deleted pages from Trash.
- Track lightweight tasks and reminders alongside notes.
- Work entirely offline, including on a fresh install with no internet ever available.

## Offline-First Principles

- The application must be fully functional with no network connection,
  immediately after installation.
- No feature may require a network round-trip to function.
- All persistent data lives in a local SQLite database and a local file
  storage directory owned by the application.
- The app must never silently degrade because a remote service is
  unreachable — because no remote service is ever contacted.

## Privacy Principles

- No user data leaves the device under any circumstance.
- No analytics, telemetry, crash reporting, or usage tracking.
- No remote authentication, accounts, or cloud sync.
- No background network requests of any kind.
- Any future optional feature that would require network access (e.g. an
  optional cloud backup) must be opt-in, clearly disclosed, and out of scope
  until explicitly designed and approved.

## Functional Scope (Long-Term Vision)

- Hierarchical pages with unlimited nesting.
- Rich block-based editor (BlockNote).
- File and PDF attachments, stored locally, copied into app-managed storage.
- Global full-text search (SQLite FTS5).
- Lightweight database objects with table, board, list, gallery, and calendar views.
- Relations and rollups between database records.
- Tasks and reminders with due dates.
- Favorites and recently-viewed pages.
- Trash with restore.
- Local backup and restore.
- Optional application lock (local passphrase, no server involved).
- Optional offline AI assistance (local model only, no cloud calls).

## Non-Functional Requirements

- **Offline-first**: works with no network access at all times.
- **Local-only persistence**: SQLite is the single source of truth.
- **Data durability**: no data loss on crash; transactions for multi-step writes.
- **Performance**: page navigation and search must feel instant on typical
  personal note volumes (thousands of pages).
- **Maintainability**: strict TypeScript, layered architecture, repository
  pattern, no SQL in UI components.
- **Testability**: repositories, migrations, and core logic unit-testable in
  isolation from the UI.
- **Security**: no hardcoded secrets, path traversal prevention, validated
  file imports, minimal Tauri capability surface.
- **Portability of data**: user data must be recoverable/exportable without
  proprietary lock-in beyond the local SQLite file and file storage directory.

## Features Included in the Long-Term Vision

Block editor, attachments, PDF viewing, global search, database views
(table/board/list/gallery/calendar), relations/rollups, tasks/reminders,
import/export, backup/restore, optional app lock, optional local encryption,
optional offline AI.

## Features Deliberately Excluded

- Multi-user accounts, sharing, or permissions.
- Any cloud sync, remote backend, or remote database.
- Telemetry or analytics of any kind.
- Real-time collaboration.
- Mobile or web clients (macOS desktop only, for now).
- Any AI feature that calls a remote model/API.

## Definition of the First Usable Version

The first usable version (end of Phase 1, see
[FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)) is a working desktop shell that lets
the user create, rename, nest, favorite, delete, and restore plain pages
backed by real SQLite persistence, with working navigation and Trash — before
any rich-text editor, attachments, or database features exist. It proves the
core architecture (Tauri + SQLite + repository layer + migrations) end to end.
