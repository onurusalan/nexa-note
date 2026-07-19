import type { Migration } from "./types";

/**
 * Offline Miro-like whiteboards (whiteboard/document studio session).
 * A whiteboard's current content lives in `whiteboards.scene_json`
 * (the same "current row, not a chain of diffs" pattern
 * `page_contents` already uses for page content); `whiteboard_revisions`
 * holds immutable historical snapshots (automatic + manual "Save
 * Version"), mirroring `page_versions`' own separation of "current" vs.
 * "history" rather than inventing a new pattern. See
 * docs/WHITEBOARD_ARCHITECTURE.md.
 *
 * `scene_json` stores Excalidraw's own serializable scene format
 * (elements + minimal appState) — never a base64 image, never an
 * absolute filesystem path, never a remote URL; local images are
 * referenced only by a stable NexaNote attachment id (resolved to a
 * real file at render time, exactly like every other attachment
 * reference in this app).
 *
 * `page_whiteboards` links an embedded whiteboard block
 * (`src/lib/blocks/whiteboardBlock.tsx`, not yet implemented as of this
 * migration) to a page/block — a page never stores the scene itself,
 * only this reference, so autosave/version-history payloads stay small
 * regardless of how large a whiteboard's own content grows.
 */
export const migration0007Whiteboards: Migration = {
  version: 7,
  name: "whiteboards",
  up: [
    `CREATE TABLE whiteboards (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      scene_json TEXT NOT NULL,
      scene_hash TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
      is_template INTEGER NOT NULL DEFAULT 0 CHECK (is_template IN (0, 1)),
      template_category TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      trashed_at TEXT NULL
    )`,
    `CREATE INDEX idx_whiteboards_trashed_at ON whiteboards(trashed_at)`,
    `CREATE INDEX idx_whiteboards_is_favorite ON whiteboards(is_favorite)`,
    `CREATE INDEX idx_whiteboards_is_template ON whiteboards(is_template)`,
    `CREATE TABLE whiteboard_revisions (
      id TEXT PRIMARY KEY,
      whiteboard_id TEXT NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
      scene_json TEXT NOT NULL,
      scene_hash TEXT NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('automatic', 'manual', 'before_restore')),
      label TEXT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_whiteboard_revisions_whiteboard_id ON whiteboard_revisions(whiteboard_id)`,
    `CREATE TABLE page_whiteboards (
      page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      block_id TEXT NOT NULL,
      whiteboard_id TEXT NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (page_id, block_id)
    )`,
    `CREATE INDEX idx_page_whiteboards_whiteboard_id ON page_whiteboards(whiteboard_id)`,
  ],
};
