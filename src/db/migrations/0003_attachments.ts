import type { Migration } from "./types";

/**
 * Phase 2C1: local image attachment metadata.
 *
 * `page_id REFERENCES pages(id) ON DELETE CASCADE` mirrors every other
 * page-owned table (`page_contents`, `favorites`, `recent_pages` — see
 * migration 0001). This is safe for Trash: moving a page to Trash is a
 * soft-delete (`pages.is_trashed`), which never deletes the `pages` row,
 * so `ON DELETE CASCADE` is never triggered by Trash/restore — attachment
 * *metadata* rows survive Trash and restore untouched. The cascade only
 * matters if a page row is ever hard-deleted (not implemented anywhere in
 * NexaNote yet), and even then it only removes the metadata *row* — never
 * the physical file on disk, since deduplication means a physical file may
 * still be referenced by other attachment rows. Physical file cleanup is
 * explicit, future, and out of scope for Phase 2C1 (see
 * docs/ATTACHMENT_ARCHITECTURE.md "Orphan Policy").
 *
 * Deduplication design: `relative_path` is derived entirely from the
 * file's own SHA-256 hash (see `src-tauri/src/attachments.rs`), so two
 * attachment rows with identical bytes naturally share the same
 * `relative_path` — deliberately not a separate blob/reference table,
 * since a single `attachments` table with a hash-derived path already
 * gives physical dedup without the complexity of a two-table design (see
 * docs/ATTACHMENT_ARCHITECTURE.md "Deduplication").
 *
 * `detached_at` is written by a future "remove image block" flow to mark
 * a row as no longer referenced by any page content, without physically
 * deleting anything — reserved for a future garbage-collection phase, not
 * acted upon anywhere in Phase 2C1.
 */
export const migration0003Attachments: Migration = {
  version: 3,
  name: "attachments",
  up: [
    `CREATE TABLE attachments (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      width INTEGER NOT NULL CHECK (width > 0),
      height INTEGER NOT NULL CHECK (height > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      detached_at TEXT NULL
    )`,
    `CREATE INDEX idx_attachments_page_id ON attachments(page_id)`,
    `CREATE INDEX idx_attachments_sha256 ON attachments(sha256)`,
    `CREATE INDEX idx_attachments_relative_path ON attachments(relative_path)`,
  ],
};
