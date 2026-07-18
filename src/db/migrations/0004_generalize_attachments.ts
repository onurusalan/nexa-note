import type { Migration } from "./types";

/**
 * Phase B: generalizes the Phase 2C1 image-only `attachments` table to
 * also hold PDF and generic-file rows. SQLite has no `ALTER TABLE ...
 * ALTER COLUMN`/`ADD CONSTRAINT`, so widening a `CHECK` constraint and
 * making `width`/`height` nullable requires the standard SQLite table-
 * rebuild pattern: create a new table with the desired shape, copy every
 * existing row across, drop the old table, rename the new one into place,
 * then recreate its indexes. The migration runner
 * (`src/db/migrationRunner.ts`) already wraps every migration's `up`
 * statements in one transaction, so this rebuild is atomic — either all
 * of it applies or none of it does, exactly the same guarantee migration
 * 0003's single `CREATE TABLE` had.
 *
 * `attachments` has no incoming foreign key from any other table (it only
 * references `pages`), so this rebuild does not require the
 * `PRAGMA foreign_keys=OFF` dance SQLite's own documentation recommends
 * for rebuilding a table other tables point *into*.
 *
 * Preserved exactly for every existing (Phase 2C1, image-only) row: `id`,
 * `page_id`, `original_name`, `relative_path`, `mime_type`, `size_bytes`,
 * `sha256`, `width`, `height`, `created_at`, `updated_at`, `detached_at`.
 * Every existing row is backfilled with `kind = 'image'` (the only kind
 * that existed before this migration) and `page_count = NULL` (a concept
 * that only applies to PDFs).
 *
 * New columns:
 * - `kind`: `'image' | 'pdf' | 'generic_file'` — see
 *   `src-tauri/src/attachments.rs`'s `AttachmentKind` and
 *   `src/domain/attachment.ts`'s `AttachmentKind`.
 * - `page_count`: nullable, PDF-only metadata. Deliberately never
 *   populated by the import pipeline in this phase (a full PDF page-count
 *   parse belongs to PDF.js on the frontend, which the embedded viewer
 *   already needs to run anyway — see docs/PDF_ARCHITECTURE.md "Page
 *   Count" for why persisting it here was intentionally deferred rather
 *   than duplicating a PDF parser into the Rust import path).
 *
 * `mime_type`'s allow-list is widened to the Phase B generic-file
 * allow-list (see docs/PDF_ARCHITECTURE.md "Supported Generic File
 * Formats") plus `application/pdf`.
 *
 * `width`/`height` become nullable (`NULL` for PDF/generic-file rows) but
 * gain a stronger combined constraint: they must be both-present for an
 * image row and both-absent for every other kind — a defensive check
 * matching the domain model's own invariant (`src/domain/attachment.ts`),
 * enforced at the database layer too, not just in application code.
 */
export const migration0004GeneralizeAttachments: Migration = {
  version: 4,
  name: "generalize_attachments",
  up: [
    `CREATE TABLE attachments_new (
      id TEXT PRIMARY KEY,
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'generic_file')),
      original_name TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN (
        'image/png', 'image/jpeg', 'image/webp', 'image/gif',
        'application/pdf',
        'text/plain', 'text/markdown', 'application/json', 'text/csv', 'application/zip',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      )),
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      width INTEGER NULL CHECK (width IS NULL OR width > 0),
      height INTEGER NULL CHECK (height IS NULL OR height > 0),
      page_count INTEGER NULL CHECK (page_count IS NULL OR page_count > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      detached_at TEXT NULL,
      CHECK (
        (kind = 'image' AND width IS NOT NULL AND height IS NOT NULL)
        OR (kind != 'image' AND width IS NULL AND height IS NULL)
      )
    )`,
    `INSERT INTO attachments_new
       (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
     SELECT
       id, page_id, 'image', original_name, relative_path, mime_type, size_bytes, sha256, width, height, NULL, created_at, updated_at, detached_at
     FROM attachments`,
    `DROP TABLE attachments`,
    `ALTER TABLE attachments_new RENAME TO attachments`,
    `CREATE INDEX idx_attachments_page_id ON attachments(page_id)`,
    `CREATE INDEX idx_attachments_sha256 ON attachments(sha256)`,
    `CREATE INDEX idx_attachments_relative_path ON attachments(relative_path)`,
    `CREATE INDEX idx_attachments_kind ON attachments(kind)`,
  ],
};
