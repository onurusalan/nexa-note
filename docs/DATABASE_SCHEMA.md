# NexaNote — Database Schema (Proposed, Phase 1 Scope + Future Areas)

This document proposes the initial SQLite schema. **Nothing beyond what is
listed under "Phase 1 Core Schema" is implemented in Step 1** — this is a
design document to guide Phase 1 and later phases.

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

## Phase 1 Core Schema

### `pages`

**Purpose**: The universal node of the app. Every page — plain note or
future database record — is a row here, satisfying "every database record
must also be an editable page."

- **Primary key**: `id TEXT PRIMARY KEY` (UUID v4).
- **Important columns**:
  - `parent_id TEXT NULL` — self-referencing FK, `NULL` for root-level pages. Enables unlimited nesting.
  - `title TEXT NOT NULL DEFAULT ''`
  - `icon TEXT NULL` — emoji or icon identifier.
  - `sort_order INTEGER NOT NULL DEFAULT 0` — sibling ordering.
  - `is_trashed INTEGER NOT NULL DEFAULT 0` — soft-delete flag (0/1).
  - `trashed_at TEXT NULL`
  - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
- **Foreign keys**: `parent_id REFERENCES pages(id) ON DELETE CASCADE`
  (deleting a page cascades to its children at the row level; the app-level
  UX still routes through Trash — cascading applies to permanent purge, not
  the everyday soft-delete flow, which only sets `is_trashed`).
- **Indexes**: `idx_pages_parent_id (parent_id)`, `idx_pages_is_trashed (is_trashed)`.
- **Delete behavior**: Everyday delete is a soft delete (`is_trashed = 1`,
  `trashed_at = now`). Permanent purge (from Trash) issues a real `DELETE`,
  which cascades to children, `page_contents`, `page_versions`,
  `attachments`, `favorites`, `recent_pages`, and `search_index` rows via FK
  cascade / repository-managed cleanup.
- **Migration considerations**: `parent_id` self-FK requires
  `PRAGMA foreign_keys = ON` and care with cascade semantics during bulk
  moves; nesting depth is unbounded by design (no `CHECK` on depth).

### `page_contents`

**Purpose**: Holds the *current* versioned rich-text JSON body for a page,
separate from the searchable plain text (requirement: rich-text content
stored as versioned JSON; searchable text stored separately).

- **Primary key**: `page_id TEXT PRIMARY KEY`.
- **Important columns**:
  - `content_json TEXT NOT NULL` — serialized BlockNote document.
  - `schema_version INTEGER NOT NULL` — version of the content JSON shape,
    for forward migrations of the editor's document format.
  - `updated_at TEXT NOT NULL`
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: none beyond the PK (1:1 with `pages`).
- **Delete behavior**: cascades with parent page purge.
- **Migration considerations**: `schema_version` lets a future migration
  transform stored JSON without touching unrelated tables.

### `page_versions`

**Purpose**: Append-only history of `page_contents`, enabling "versioned
JSON" at the history level (undo / recovery), not just current-state
versioning.

- **Primary key**: `id TEXT PRIMARY KEY` (UUID).
- **Important columns**: `page_id`, `content_json`, `schema_version`, `created_at`.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: `idx_page_versions_page_id (page_id, created_at)`.
- **Delete behavior**: cascades with parent page purge. A retention policy
  (e.g. cap versions per page, or time-box them) is a future decision (ADR).
- **Migration considerations**: written on debounced autosave commits, not
  every keystroke — exact snapshot cadence is a Phase 2 design detail (editor
  not built in Phase 1).

### `attachments`

**Purpose**: Metadata for files copied into the app-managed attachments
directory (requirement: absolute paths never stored; only relative paths).

- **Primary key**: `id TEXT PRIMARY KEY` (UUID).
- **Important columns**:
  - `page_id TEXT NOT NULL`
  - `relative_path TEXT NOT NULL` — relative to the app data directory's `attachments/` root.
  - `original_filename TEXT NOT NULL`
  - `mime_type TEXT NOT NULL`
  - `size_bytes INTEGER NOT NULL`
  - `content_hash TEXT NOT NULL` — for duplicate detection (see [FILE_STORAGE.md](FILE_STORAGE.md)).
  - `created_at TEXT NOT NULL`
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: `idx_attachments_page_id (page_id)`, `idx_attachments_content_hash (content_hash)`.
- **Delete behavior**: DB row cascades on page purge; the repository layer
  is responsible for deleting the underlying file from disk in the same
  operation (not a raw FK concern — files aren't in SQLite).
- **Migration considerations**: not implemented until Phase 3
  (attachments/PDF); table is designed now so `pages` FK relationships are
  stable from Phase 1 onward.

### `favorites`

**Purpose**: User-marked favorite pages, ordered.

- **Primary key**: `page_id TEXT PRIMARY KEY`.
- **Important columns**: `sort_order INTEGER NOT NULL`, `created_at TEXT NOT NULL`.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: PK covers lookup; `idx_favorites_sort_order` if list ordering queries need it.
- **Delete behavior**: row removed when the page is purged, or explicitly
  when un-favorited.
- **Migration considerations**: none notable.

### `recent_pages`

**Purpose**: Tracks most-recently-visited pages for the "Recent" UI list.

- **Primary key**: `page_id TEXT PRIMARY KEY` (one row per page; visiting again updates `visited_at`).
- **Important columns**: `visited_at TEXT NOT NULL`.
- **Foreign keys**: `page_id REFERENCES pages(id) ON DELETE CASCADE`.
- **Indexes**: `idx_recent_pages_visited_at (visited_at)` for "most recent N" queries.
- **Delete behavior**: cascades with page purge; repository also caps
  retained rows (e.g. keep latest 50) by deleting the oldest beyond the cap.
- **Migration considerations**: none notable.

### Trash metadata

**Purpose**: Trash is modeled as a *state* on `pages`
(`is_trashed`, `trashed_at`) rather than a separate table, so a trashed page
remains a normal, fully editable page row — consistent with "every record is
also an editable page" and avoiding data duplication. No separate `trash`
table is created. Restoring = `is_trashed = 0, trashed_at = NULL`. A view
`v_trash` may be added later for convenience.

- **Delete behavior**: permanent purge from Trash issues a real `DELETE`
  from `pages`, cascading to dependent tables as described above.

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

### `schema_migrations`

**Purpose**: Tracks which migrations have been applied, so the migration
runner is idempotent and safe to run on every app start.

- **Primary key**: `version INTEGER PRIMARY KEY`.
- **Important columns**: `name TEXT NOT NULL`, `applied_at TEXT NOT NULL`.
- **Foreign keys**: none.
- **Indexes**: PK only (sequential scan is fine at this table's size).
- **Delete behavior**: rows are never deleted; migrations are forward-only
  in the running app (down-migrations, if any, are a manual/dev-time tool).
- **Migration considerations**: this table is itself created by migration
  `0001`, before anything else.

### `search_index` (SQLite FTS5)

**Purpose**: Global full-text search source of truth, per requirement
"SQLite FTS5 must be used for global full-text search" and "searchable
plain text stored separately" from rich JSON content.

- Declared as `CREATE VIRTUAL TABLE search_index USING fts5(page_id UNINDEXED, title, body_text);`
  (or `content=` external-content mode as a later optimization — undecided,
  candidate ADR).
- **Primary key**: FTS5 has no traditional PK; `page_id` is the join key back to `pages`.
- **Foreign keys**: none (FTS5 virtual tables don't support real FKs); the
  repository layer is responsible for keeping rows in sync with `pages`
  deletes (delete the FTS row when a page is purged).
- **Indexes**: FTS5 manages its own internal index structures.
- **Delete behavior**: repository deletes the matching `search_index` row
  on page purge; on soft-delete (Trash), the row is typically left
  searchable-or-not per product decision (recommendation: exclude trashed
  pages from search by filtering `is_trashed` via a join in the query, not
  by deleting the FTS row, so restore doesn't require reindexing).
- **Migration considerations**: FTS5 virtual table schema changes usually
  require drop + recreate + repopulate, which the migration runner must
  handle explicitly (not a simple `ALTER TABLE`).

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
