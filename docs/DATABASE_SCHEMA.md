# NexaNote — Database Schema (Phase 1A Implemented + Future Areas)

This document originally proposed the initial SQLite schema as a design-only
document (Step 1). **As of Phase 1A, `pages`, `page_contents`, `favorites`,
`recent_pages`, and `schema_migrations` are implemented** via
`src/db/migrations/0001_init.ts`, with three small, documented deviations
from the original proposal — see "Phase 1A Implementation Notes" below.
**As of Phase 2C1, `attachments` is also implemented** (migration `0003`,
local images only — see below and
[ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md)), **generalized
in Phase B** (migration `0004_generalize_attachments`, adding `kind`/
`page_count` and nullable `width`/`height` to also support PDF and
generic-file rows — see [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md)).
**As of Phase C, `page_versions`, `page_recovery_drafts`, and
`backup_records` are also implemented** (migration `0005_page_versions` —
see below, [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md),
and [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)). **`attachments` was
generalized again** (migration `0006_audio_attachments`) to add
`kind = 'audio'` and nullable `duration_ms`/`audio_codec`/
`sample_rate_hz`/`channel_count` columns, and a new `audio_transcripts`
table was created additively (initially empty/unused) — see
[AUDIO_NOTES_ARCHITECTURE.md](AUDIO_NOTES_ARCHITECTURE.md). **A later
session put `audio_transcripts` to use** for offline on-device
transcription — its schema was already exactly right, so no further
migration was needed — see
[OFFLINE_AUDIO_TRANSCRIPTION.md](OFFLINE_AUDIO_TRANSCRIPTION.md) and
[NATIVE_SPEECH_BRIDGE.md](NATIVE_SPEECH_BRIDGE.md). **A later session
added `whiteboards`, `whiteboard_revisions`, and `page_whiteboards`**
(migration `0007_whiteboards`, fully additive) for offline Miro-like
whiteboards — see
[WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md). **A later
session added `whiteboard_files`** (migration `0008_whiteboard_files`,
fully additive) mapping a whiteboard's local pasted/dropped images to
physical files stored through the same attachment-import pipeline, and
**added a nullable `thumbnail_data_url` column to `whiteboards`**
(migration `0009_whiteboard_thumbnails`, a plain `ADD COLUMN`) caching
a small locally-rendered PNG preview of the whiteboard's scene. **A
later session added a nullable `template_description` column to
`whiteboards`** (migration `0010_whiteboard_template_description`, a
plain `ADD COLUMN`) to support user-saved templates — see
[USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md). This put
the previously-reserved `is_template`/`template_category` columns
(from migration `0007`) to use for the first time. **A later session
added `search_documents`, `search_documents_fts`, and
`search_index_meta`** (migration `0011_search_fts5`, fully additive)
implementing the local SQLite FTS5 search foundation — see
"`search_documents` / `search_documents_fts` / `search_index_meta`"
below and [SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md).
`application_settings` remains design-only, not yet created by any
migration.

All tables use `TEXT` UUID primary keys (see [ARCHITECTURE.md](ARCHITECTURE.md)
rule: application entities use UUIDs), `TEXT` ISO-8601 timestamps
(`created_at`, `updated_at`), and are created/altered exclusively through
numbered migration files (see `schema_migrations` below).

## Entity Relationship Diagram (Phase 1 Core Schema)

```mermaid
erDiagram
    PAGES ||--o{ PAGES : "parent_id (self-reference)"
    PAGES ||--|| PAGE_CONTENTS : "has current content"
    PAGES ||--o{ PAGE_VERSIONS : "has history"
    PAGES ||--o{ ATTACHMENTS : "has"
    PAGES ||--o{ FAVORITES : "favorited as"
    PAGES ||--o{ RECENT_PAGES : "visited as"
    PAGES ||--o{ SEARCH_INDEX : "indexed as"

    PAGES {
        text id PK
        text parent_id FK
        text title
        text icon
        integer sort_order
        integer is_trashed
        text trashed_at
        text created_at
        text updated_at
    }
    PAGE_CONTENTS {
        text page_id PK, FK
        text content_json
        integer schema_version
        text updated_at
    }
    PAGE_VERSIONS {
        text id PK
        text page_id FK
        text content_json
        integer schema_version
        text created_at
    }
    ATTACHMENTS {
        text id PK
        text page_id FK
        text relative_path
        text original_filename
        text mime_type
        integer size_bytes
        text content_hash
        text created_at
    }
    FAVORITES {
        text page_id PK, FK
        integer sort_order
        text created_at
    }
    RECENT_PAGES {
        text page_id PK, FK
        text visited_at
    }
    APPLICATION_SETTINGS {
        text key PK
        text value_json
        text updated_at
    }
    SCHEMA_MIGRATIONS {
        integer version PK
        text name
        text applied_at
    }
    SEARCH_INDEX {
        text page_id PK, FK
        text title
        text body_text
    }
```

## Phase 1A Implementation Notes

Three deviations from the original proposal, made during Phase 1A and
reflected in the schema descriptions below:

1. **`sort_order` → `position`**: the `pages.sort_order` and
   `favorites.sort_order` columns proposed above were implemented as
   `position` instead, matching the Phase 1A task instructions. Semantics
   are unchanged (integer sibling ordering).
2. **`schema_migrations` is bootstrapped by the runner, not by migration
   0001**: the migration runner must query `schema_migrations` *before* it
   can know whether migration 0001 has already run, so the runner itself
   issues an idempotent `CREATE TABLE IF NOT EXISTS schema_migrations` as a
   bootstrap step (`src/db/migrationRunner.ts`), ahead of applying any
   migration. This sidesteps a chicken-and-egg ordering problem and is a
   common pattern for hand-rolled migration runners.
3. **`application_settings` was not created in Phase 1A**: nothing in
   Phase 1A reads or writes application settings, so the table was deferred
   rather than created speculatively, per the project's anti-overengineering
   guidance. It will be added by a future migration once a real consumer
   exists.

**Phase A note**: `createPage`/`restorePage` (the two operations that
write both `pages` and `page_contents`, or write `pages` more than once
atomically) now execute through a dedicated Rust transactional connection
(`src-tauri/src/db.rs`) instead of `@tauri-apps/plugin-sql`'s pooled
connection, for structural atomicity reasons unrelated to the schema
itself — no table, column, or migration changed. See
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md).

## Phase 1 Core Schema

### `pages` — **implemented (migration 0001)**

**Purpose**: The universal node of the app. Every page — plain note or
future database record — is a row here, satisfying "every database record
must also be an editable page."

- **Primary key**: `id TEXT PRIMARY KEY` (UUID v4).
- **Important columns**:
  - `parent_id TEXT NULL` — self-referencing FK, `NULL` for root-level pages. Enables unlimited nesting.
  - `title TEXT NOT NULL DEFAULT ''`
  - `icon TEXT NULL` — emoji or icon identifier.
  - `position INTEGER NOT NULL DEFAULT 0` — sibling ordering (named `position`, not `sort_order` — see Phase 1A Implementation Notes above).
  - `is_trashed INTEGER NOT NULL DEFAULT 0 CHECK (is_trashed IN (0, 1))` — soft-delete flag.
  - `trashed_at TEXT NULL`
  - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
- **Foreign keys**: `parent_id REFERENCES pages(id) ON DELETE CASCADE`
  (deleting a page cascades to its children at the row level; the app-level
  UX still routes through Trash — cascading applies to permanent purge, not
  the everyday soft-delete flow, which only sets `is_trashed`).
- **Indexes**: `idx_pages_parent_id (parent_id)`, `idx_pages_is_trashed (is_trashed)`,
  `idx_pages_parent_position (parent_id, position)`.
- **Delete behavior**: Everyday delete is a soft delete (`is_trashed = 1`,
  `trashed_at = now`), and **as implemented in Phase 1A, cascades to all
  descendants** (trashing a parent trashes its whole subtree together — see
  the Trash policy in docs/PHASE_1_PLAN.md). Permanent purge (from Trash,
  not yet implemented) would issue a real `DELETE`, cascading to children,
  `page_contents`, `page_versions`, `attachments`, `favorites`,
  `recent_pages`, and `search_documents`/`search_documents_fts` rows via FK
  cascade / repository-managed cleanup (pages still have no permanent-purge
  path as of Phase 14 — see "Delete behavior" above).
- **Migration considerations**: `parent_id` self-FK requires
  `PRAGMA foreign_keys = ON` (enabled by `src/db/pragmas.ts` on every
  connection) and care with cascade semantics during bulk moves; nesting
  depth is unbounded by design (no `CHECK` on depth — verified in tests to
  12+ levels).

### `page_contents` — **implemented (migration 0001); real BlockNote content as of Phase 2A**

**Purpose**: Holds the *current* versioned rich-text JSON body for a page,
separate from the searchable plain text (requirement: rich-text content
stored as versioned JSON; searchable text stored separately).

- **Primary key**: `page_id TEXT PRIMARY KEY`.
- **Important columns**:
  - `content_json TEXT NOT NULL` — a JSON array of BlockNote `Block`
    objects, written by `PageRepository.savePageContent`
    (`src/repositories/pageRepository.ts`). `"[]"` (the Phase 1A
    placeholder `createPage` still writes for a brand-new page) is treated
    as "no content yet" — see docs/EDITOR_ARCHITECTURE.md "Existing
    Empty-Content Compatibility".
  - `plain_text TEXT NOT NULL DEFAULT ''` — the searchable plain-text
    projection for a future FTS5 index (not implemented yet). Populated on
    every `savePageContent` call, derived from `content_json`'s blocks —
    see docs/EDITOR_ARCHITECTURE.md "Plain-Text Extraction". Empty for any
    page whose content has never been saved through the Phase 2A editor.
  - `schema_version INTEGER NOT NULL DEFAULT 1` — version of the content
    JSON shape (`PAGE_CONTENT_SCHEMA_VERSION`), independent of the
    database migration version below — see docs/EDITOR_ARCHITECTURE.md
    "Schema Version vs. Migration Version".
  - `updated_at TEXT NOT NULL`
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: none beyond the PK (1:1 with `pages`).
- **Delete behavior**: cascades with parent page purge.
- **Migration considerations**: `schema_version` lets a future migration
  transform stored JSON without touching unrelated tables.
- **Trigger (migration 0002)**: `trg_page_contents_touches_page` — an
  `AFTER UPDATE OF content_json, plain_text` trigger that sets
  `pages.updated_at` to match, so `savePageContent` stays a single
  `UPDATE` statement instead of needing a second app-level statement. See
  "`schema_migrations`" below and docs/EDITOR_ARCHITECTURE.md "Save
  Concurrency and Atomicity" for why this specific trigger exists despite
  the general "prefer repository-layer sync over triggers" guidance.

### `page_versions` — **implemented (migration 0005, Phase C)**

**Purpose**: Immutable historical snapshots of a page's title+content —
automatic (post-save, deduped/cooldown-gated), manual ("Save version"),
`before_restore` (safety snapshot taken immediately before any restore), and
`recovered` (promoted recovery-draft content). See
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) for the
full design — automatic snapshot policy, hashing/dedup, retention, restore
transaction, undo-via-`before_restore`.

- **Primary key**: `id TEXT PRIMARY KEY` (UUID).
- **Columns**: `page_id`, `title`, `content_json`, `content_schema_version`,
  `content_hash` (SHA-256, `CHECK (length(content_hash) = 64)`), `source`
  (`CHECK IN ('automatic', 'manual', 'before_restore', 'recovered')`),
  `label` (nullable, `CHECK (length(label) <= 120)`), `created_at`,
  `created_by_action` (nullable, e.g. `"restore_page_version"`).
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: `idx_page_versions_page_id_created_at (page_id, created_at)`,
  `idx_page_versions_page_id_source (page_id, source)`.
- **Delete behavior**: cascades with parent page purge. Retention: the
  newest 100 `automatic` versions per page are kept; older automatic
  versions are pruned after each new automatic insert. `manual`/
  `before_restore`/`recovered` versions are never pruned.
- **Immutability**: never `UPDATE`d after insertion — restoring a version
  writes new canonical state, never mutates the row restored from.

### `page_recovery_drafts` — **implemented (migration 0005, Phase C)**

**Purpose**: One mutable row per page holding the most recent unsaved
editor content, for crash/interrupted-session recovery. See
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#recovery-drafts).

- **Primary key**: `page_id TEXT PRIMARY KEY` (one row per page — upserted,
  never appended).
- **Columns**: `title`, `content_json`, `content_schema_version`,
  `content_hash` (`CHECK (length(content_hash) = 64)`), `editor_session_id`,
  `updated_at`, `base_saved_hash` (nullable).
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Delete behavior**: cascades with parent page purge; also deleted
  explicitly on successful canonical save (same editor session), explicit
  discard, or successful restore-to-canonical.

### `backup_records` — **implemented (migration 0005, Phase C)**

**Purpose**: Metadata for local `.nexabackup` archives stored under the
internal `$APPDATA/backups/` directory (never inside this table, never in
the project repository). See
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#verified-local-backups).

- **Primary key**: `id TEXT PRIMARY KEY` (UUID).
- **Columns**: `relative_path` (internal-only, never returned to the
  frontend), `status` (`CHECK IN ('creating', 'ready', 'invalid', 'failed',
  'restored')`), `database_sha256`/`archive_sha256` (nullable, 64-hex),
  `size_bytes` (`CHECK (>= 0)`), `schema_version`, `page_count`/
  `attachment_count` (`CHECK (>= 0)`), `created_at`, `verified_at`
  (nullable), `failure_reason_code` (nullable), `trigger` (`CHECK IN
  ('manual', 'automatic', 'before_restore')`).
- **Foreign keys**: none — a backup is a whole-application snapshot, not
  scoped to one page.
- **Indexes**: `idx_backup_records_created_at (created_at)`,
  `idx_backup_records_status (status)`.
- **Note**: `trigger: 'automatic'`/`status: 'restored'` are schema values
  reserved for a future phase — this phase's code only ever produces
  `trigger: 'manual'` rows and never sets `status: 'restored'` (no restore
  path exists yet).

### `attachments` — **implemented (migration 0003, Phase 2C1); generalized (migration 0004, Phase B) to images, PDFs, and generic files**

**Purpose**: Metadata for local files (images, PDFs, and a conservative
generic-file allow-list) copied into the app-managed, hash-sharded
attachments directory. Full design rationale, the
`nexanote://attachment/<uuid>` reference format stored in page content,
and the import pipeline are in
[ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) and
[PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) — this section covers only
the table shape as of migration 0004.

- **Primary key**: `id TEXT PRIMARY KEY` (UUID).
- **Important columns**:
  - `page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE`
  - `kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'generic_file'))` —
    **added migration 0004**.
  - `original_name TEXT NOT NULL` — display-only metadata; never used to
    construct the on-disk filename.
  - `relative_path TEXT NOT NULL` — relative to the app data directory
    (e.g. `attachments/images/ab/cd/<sha256>.png`,
    `attachments/pdf/ab/cd/<sha256>.pdf`), derived entirely from the
    file's content hash. Validated as non-absolute and traversal-free by
    the repository layer before insert (defense in depth — the only real
    producer, `src-tauri/src/attachments.rs`, already only emits
    well-formed values).
  - `mime_type TEXT NOT NULL CHECK (mime_type IN (...))` — **widened in
    migration 0004** from the original 4 image types to also include
    `application/pdf` and the Phase B generic-file allow-list (see
    [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Supported Generic File
    Formats" for the exact list).
  - `size_bytes INTEGER NOT NULL CHECK (size_bytes > 0)`
  - `sha256 TEXT NOT NULL CHECK (length(sha256) = 64)` — content hash;
    identical bytes across different imports (even across different
    pages, even across different kinds in principle, though that cannot
    occur in practice) share the same `relative_path`, giving physical
    deduplication without a separate blob/reference table.
  - `width INTEGER NULL CHECK (width IS NULL OR width > 0)`,
    `height INTEGER NULL CHECK (height IS NULL OR height > 0)` — **made
    nullable in migration 0004** (from a real decode, not the file header
    alone, when present); a combined `CHECK` (see migration 0004) enforces
    both present for `kind = 'image'` and both absent otherwise.
  - `page_count INTEGER NULL CHECK (page_count IS NULL OR page_count > 0)` —
    **added migration 0004**, PDF-only metadata, currently always `NULL`
    (see [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Known Limitations").
  - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` — UTC ISO-8601,
    matching every other table.
  - `detached_at TEXT NULL` — reserved for a future garbage-collection
    phase to mark a row as no longer referenced by any block; nothing
    writes to it yet.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`. Safe
  for Trash: moving a page to Trash is a soft-delete
  (`pages.is_trashed`), which never deletes the `pages` row, so this
  cascade is never triggered by Trash/restore — attachment metadata
  survives Trash and restore untouched. The cascade only matters for a
  hard page delete (not implemented anywhere in NexaNote), and even then
  only removes the metadata row, never the physical file (which may
  still be referenced by other attachment rows via dedup).
- **Indexes**: `idx_attachments_page_id (page_id)`,
  `idx_attachments_sha256 (sha256)`,
  `idx_attachments_relative_path (relative_path)`,
  `idx_attachments_kind (kind)` (**added migration 0004**).
- **Delete behavior**: no code path deletes an `attachments` row or its
  physical file in Phase 2C1 — see
  [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) "Orphan
  Policy".
- **Migration considerations**: no PDF/audio/video-specific columns —
  Phase 2C1 is images only. A future attachment type would likely need
  its own table or a nullable `kind` discriminator column, decided when
  that phase begins.

### `favorites` — **implemented (migration 0001)**

**Purpose**: User-marked favorite pages, ordered.

- **Primary key**: `page_id TEXT PRIMARY KEY`.
- **Important columns**: `position INTEGER NOT NULL DEFAULT 0` (append-at-end, same strategy as `pages.position`), `created_at TEXT NOT NULL`.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: PK covers lookup; `idx_favorites_position (position)`.
- **Delete behavior**: row removed when the page is purged, or explicitly
  when un-favorited (`removeFavorite`).
- **Migration considerations**: none notable.
- **Phase 1A behavior**: `listFavorites` joins to `pages` and filters
  `is_trashed = 0`, so a trashed page's favorite row is preserved (not
  deleted) but hidden from listings until the page is restored.
- **Phase 1C: favorite persistence through Trash — confirmed policy**. The
  Phase 1A behavior above already implements the "preferred policy" from
  docs/PHASE_1_PLAN.md exactly: trashing a favorited page does not touch
  its `favorites` row at all (`movePageToTrash` only updates `pages`), so
  `isFavorite(pageId)` (new in Phase 1C, below) still returns `true` for a
  trashed-but-favorited page even though it's excluded from
  `listFavorites()`. No repository change was needed for this policy —
  Phase 1C added a repository test confirming it explicitly
  (`favorite persistence through trash` in `pageRepository.test.ts`).
- **`isFavorite(pageId)` — added in Phase 1C**: `SELECT page_id FROM
  favorites WHERE page_id = ? LIMIT 1`, returning a boolean. Deliberately
  does not require the page to exist first (unlike `addFavorite`) — a
  focused, single-purpose query used by `useIsFavorite` for the page-header
  favorite toggle, cheaper than loading the whole favorites list to derive
  one boolean.

### `recent_pages` — **implemented (migration 0001)**

**Purpose**: Tracks most-recently-visited pages for the "Recent" UI list.

- **Primary key**: `page_id TEXT PRIMARY KEY` (one row per page; visiting again updates `visited_at`).
- **Important columns**: `visited_at TEXT NOT NULL`.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: `idx_recent_pages_visited_at (visited_at)` for "most recent N" queries.
- **Delete behavior**: cascades with page purge.
- **Migration considerations**: none notable.
- **Phase 1A behavior**: `recordRecentPage` upserts via
  `ON CONFLICT(page_id) DO UPDATE`, so revisiting a page updates its
  timestamp in place rather than creating unbounded duplicate rows. No
  retention cap (e.g. "keep latest 50") is enforced yet — `listRecentPages`
  takes a caller-supplied, Zod-validated `limit` (default 50, max 200)
  instead; a hard cap on stored rows is deferred to a later phase if it
  proves necessary.

### Trash metadata

**Purpose**: Trash is modeled as a *state* on `pages`
(`is_trashed`, `trashed_at`) rather than a separate table, so a trashed page
remains a normal, fully editable page row — consistent with "every record is
also an editable page" and avoiding data duplication. No separate `trash`
table is created. Restoring = `is_trashed = 0, trashed_at = NULL`. A view
`v_trash` may be added later for convenience.

- **Delete behavior**: permanent purge from Trash issues a real `DELETE`
  from `pages`, cascading to dependent tables as described above. **Not
  implemented as of Phase 1C** — Trash in the UI is restore-only, by
  design; no "empty Trash" or permanent-delete control exists yet.

#### `listTrashedPages()` and the Trash display strategy — added in Phase 1C

`PageRepository.listTrashedPages()` runs:

```sql
SELECT * FROM pages WHERE is_trashed = 1 ORDER BY trashed_at DESC, position ASC
```

returning a flat, deterministically-ordered `Page[]` (most recently trashed
subtree first). This is intentionally narrow — it does **not** build a
tree — per the instruction to add "a narrowly scoped method" rather than a
second recursive-CTE tree query alongside `getPageTree()`.

Grouping the flat list into a root/descendant display tree happens in the
application layer instead: `buildTrashTree` (`src/lib/pageTreeUtils.ts`) is
a pure function (no I/O, unit-tested independent of SQLite) that classifies
each trashed page as a **root** when its parent is null, missing, or not
itself part of the same trashed set (i.e. it wasn't cascade-trashed
alongside it), and nests everything else under its trashed parent. This
avoids presenting a confusing flat, duplicate-heavy list when a whole
subtree was trashed together (the normal case, since Trash cascades — see
"Trash and Restore Policy" in docs/PHASE_1_PLAN.md), while still handling
the case where a single leaf page is trashed directly and its still-active
parent isn't in the trashed set at all.

### `application_settings`

**Purpose**: Key-value store for local app preferences (theme, sidebar
width, last-opened page, feature flags) — not user *content*.

- **Primary key**: `key TEXT PRIMARY KEY`.
- **Important columns**: `value_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
- **Foreign keys**: none.
- **Indexes**: PK only.
- **Delete behavior**: N/A (settings are upserted, rarely deleted).
- **Migration considerations**: schema-free by design (JSON value); adding
  a new setting key needs no migration, only application code changes.

### `schema_migrations` — **implemented (bootstrapped by the runner)**

**Purpose**: Tracks which migrations have been applied, so the migration
runner is idempotent and safe to run on every app start.

- **Primary key**: `version INTEGER PRIMARY KEY`.
- **Important columns**: `name TEXT NOT NULL`, `applied_at TEXT NOT NULL`.
- **Foreign keys**: none.
- **Indexes**: PK only (sequential scan is fine at this table's size).
- **Delete behavior**: rows are never deleted; migrations are forward-only
  in the running app (down-migrations, if any, are a manual/dev-time tool).
- **Migration considerations**: as implemented, this table is created by
  `src/db/migrationRunner.ts` itself (`CREATE TABLE IF NOT EXISTS`, run
  before checking which migrations are pending), **not** by migration
  `0001` — see "Phase 1A Implementation Notes" above for why.
- **Applied migrations as of Phase B**: `1_init`,
  `2_page_content_touch_trigger` (see `page_contents`'s trigger note
  above), `3_attachments`, `4_generalize_attachments`. All four apply
  cleanly to a pre-existing database with real pages — verified directly
  against the real user database (which already had Phase 1/2A/2B/2C1
  content, including one real image attachment row) via a real
  `tauri build` launch; migration 0003 only adds a new table plus
  indexes (no existing data touched); migration 0004 rebuilds the
  `attachments` table (the only migration so far that does) and was
  verified to preserve the real existing image attachment row's every
  column exactly, including its foreign key to its page.

### `search_documents` / `search_documents_fts` / `search_index_meta` — **implemented Phase 14**

**Purpose**: Global full-text search source of truth, per requirement
"SQLite FTS5 must be used for global full-text search" and "searchable
plain text stored separately" from rich JSON content. Implemented as
described here — **not** the single `search_index` FTS5-only table
originally sketched above (kept for history; superseded by this
section) — via migration `0011_search_fts5`. Full design rationale,
capability-verification methodology, and the typed
`SearchRepository` API live in
[SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md); this section
covers only the schema shape.

- **`search_documents`** (plain table) — one row per indexed page or
  whiteboard: `id INTEGER PRIMARY KEY` (SQLite's own rowid, deliberately
  reused as the paired FTS5 row's rowid), `document_key TEXT UNIQUE`
  (`"<entityType>:<entityId>"`, never an Excalidraw element id — see
  "Template instantiation and shared element ids" in
  [WHITEBOARD_RELEASE_READINESS.md](WHITEBOARD_RELEASE_READINESS.md)),
  `entity_type`, `entity_id`, `parent_entity_id` (nullable), `title`,
  `content_hash`, `source_updated_at`, `indexed_at`, `is_deleted`.
  Indexed on `(entity_type, entity_id)` (unique), `is_deleted`, and
  `parent_entity_id`.
- **`search_documents_fts`** — the actual `fts5` virtual table
  (`title`, `body`, `metadata_text`, `tokenize = 'unicode61
  remove_diacritics 2'`). A **repository-managed**, non-external-content
  design (`searchRepository.ts` keeps it in sync explicitly on every
  write) — deliberately not FTS5's own trigger-based external-content
  sync feature, for simpler crash consistency and no trigger-drift risk.
- **`search_index_meta`** — a single seeded row (`id = 1`) tracking
  `last_rebuild_at`.
- **Primary key / foreign keys**: as above; FTS5 virtual tables support
  no real FKs, so the repository (not the schema) is responsible for
  keeping `search_documents_fts` rows in sync with `search_documents`.
- **Delete behavior**: trashing an entity deletes its FTS row entirely
  (removed from active search) while keeping the `search_documents`
  metadata row (`is_deleted = 1`) for restore; restoring re-inserts
  fresh FTS content, never resurrecting stale text; permanent deletion
  removes both rows.
- **Migration considerations, resolved**: migration `0011`'s `up` is a
  capability-checking function (not a fixed SQL list) — it always
  creates the two plain tables, and only skips
  `CREATE VIRTUAL TABLE ... USING fts5(...)` if that specific statement
  reports the module unavailable (re-throwing any other error), so a
  hypothetical FTS5-less environment still gets a successful migration
  rather than blocking the whole app on startup. See
  `src/db/migrations/0011_search_fts5.ts`'s doc comment and
  [SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md) for why this
  matters in practice today (this project's test-only `node:sqlite`
  driver lacks FTS5; the real production driver does not).

## Future Schema Areas (Not Implemented Yet)

These are named and scoped for later phases (see
[FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)) so Phase 1's `pages`-centric design
doesn't box them out. No DDL for these is written in Step 1.

- **`databases`** — marks a page as a "database" container (Notion-style),
  linking a `pages` row to view/property configuration.
- **`database_properties`** — column/property definitions for a database
  (name, type: text/number/select/date/relation/etc., ordering).
- **`property_values`** — the actual per-record values for each property,
  keyed by `page_id` (a record) + `property_id`.
- **`database_views`** — saved view configurations (table/board/list/gallery/calendar), filters, sorts, grouping.
- **`relations`** — links between records across databases (many-to-many join table).
- **`rollups`** — computed aggregation definitions over a relation (count/sum/etc.).
- **`reminders`** — due dates/notifications attached to a page or task-like record.
- **`recurring_tasks`** — recurrence rules generating future task instances.

Each of these will get its own detailed schema section (purpose, PK, FKs,
indexes, delete behavior, migration plan) when its phase begins.
