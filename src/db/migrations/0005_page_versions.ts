import type { Migration } from "./types";

/**
 * Phase C: local page version history, crash/interrupted-session recovery
 * drafts, and verified local backup records. Purely additive — three new
 * tables, no changes to any existing table — so, unlike migration 0004,
 * this needs no SQLite table-rebuild dance; each `CREATE TABLE` is atomic
 * on its own, and the migration runner (`src/db/migrationRunner.ts`) wraps
 * this whole file's `up` array in one transaction regardless. See
 * docs/VERSION_HISTORY_ARCHITECTURE.md and docs/BACKUP_AND_RECOVERY.md for
 * the full design.
 *
 * ## page_versions
 *
 * Immutable historical snapshots of a page's title+content. Never updated
 * after insertion — restoring an old version creates a *new* canonical
 * state (and usually a new `before_restore` version of what was current),
 * it never mutates a `page_versions` row. `source` is narrowly constrained
 * to the four cases the app actually produces (see
 * docs/VERSION_HISTORY_ARCHITECTURE.md "Version Sources"):
 * - `automatic`: written by `save_page_content_versioned` after a
 *   successful canonical save, subject to the cooldown/dedup policy there.
 * - `manual`: the user's explicit "Save version" action.
 * - `before_restore`: an automatic safety snapshot of whatever was
 *   canonical immediately before a restore (of either a `page_versions` row
 *   or a recovery draft) overwrote it.
 * - `recovered`: written when a recovery draft is promoted to canonical
 *   content, capturing the promoted content as a version in its own right.
 *
 * `content_hash` is the SHA-256 of the same canonicalized representation
 * used to decide whether an automatic snapshot is even needed (see
 * `src/lib/versionHash.ts`) — stored (not just computed on read) so
 * dedup/retention decisions never need to re-parse every prior version's
 * `content_json` to compare.
 */
export const migration0005PageVersions: Migration = {
  version: 5,
  name: "page_versions",
  up: [
    `CREATE TABLE page_versions (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content_json TEXT NOT NULL,
      content_schema_version INTEGER NOT NULL,
      content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
      source TEXT NOT NULL CHECK (source IN ('automatic', 'manual', 'before_restore', 'recovered')),
      label TEXT NULL CHECK (label IS NULL OR length(label) <= 120),
      created_at TEXT NOT NULL,
      created_by_action TEXT NULL
    )`,
    `CREATE INDEX idx_page_versions_page_id_created_at ON page_versions(page_id, created_at)`,
    `CREATE INDEX idx_page_versions_page_id_source ON page_versions(page_id, source)`,
    // Recovery drafts: at most one live row per page (PRIMARY KEY page_id),
    // continually overwritten in place by a debounced write rather than
    // appended — see docs/BACKUP_AND_RECOVERY.md "Recovery Draft Write
    // Policy". `editor_session_id` guards against a stale/background
    // session overwriting a newer session's draft (see
    // src/lib/editorSession.ts). `base_saved_hash` records the canonical
    // content hash the draft was edited on top of, so recovery detection
    // can tell a genuinely different draft from one that merely restates
    // what's already safely saved.
    `CREATE TABLE page_recovery_drafts (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content_json TEXT NOT NULL,
      content_schema_version INTEGER NOT NULL,
      content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
      editor_session_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      base_saved_hash TEXT NULL
    )`,
    // Backup records: metadata only. The archive itself lives under the
    // internal `backups/` app-data directory (never inside this SQLite
    // file, never inside the project repository) — see
    // docs/BACKUP_AND_RECOVERY.md "Backup Package Format". `relative_path`
    // is relative to that internal backups root, validated with the same
    // canonicalize-and-`starts_with` pattern already used for attachments
    // (`src-tauri/src/attachments.rs` `verify_path_within_root`) before any
    // filesystem access. No foreign key to any page — a backup is a
    // whole-application snapshot, not scoped to one page.
    `CREATE TABLE backup_records (
      id TEXT PRIMARY KEY,
      relative_path TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('creating', 'ready', 'invalid', 'failed', 'restored')),
      database_sha256 TEXT NOT NULL CHECK (length(database_sha256) = 64),
      archive_sha256 TEXT NULL CHECK (archive_sha256 IS NULL OR length(archive_sha256) = 64),
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      schema_version INTEGER NOT NULL,
      page_count INTEGER NOT NULL CHECK (page_count >= 0),
      attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0),
      created_at TEXT NOT NULL,
      verified_at TEXT NULL,
      failure_reason_code TEXT NULL,
      trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'automatic', 'before_restore'))
    )`,
    `CREATE INDEX idx_backup_records_created_at ON backup_records(created_at)`,
    `CREATE INDEX idx_backup_records_status ON backup_records(status)`,
  ],
};
