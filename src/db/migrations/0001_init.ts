import type { Migration } from "./types";

/**
 * Phase 1A schema: pages, their (placeholder) content, favorites, and
 * recent-page tracking. See docs/DATABASE_SCHEMA.md for the full design
 * rationale.
 *
 * `application_settings` is intentionally NOT created here — nothing in
 * Phase 1A reads or writes it, and the migration infrastructure does not
 * require it either. It will be added by a future migration once a real
 * consumer exists, per the project rule against speculative schema.
 */
export const migration0001Init: Migration = {
  version: 1,
  name: "init",
  up: [
    `CREATE TABLE pages (
      id TEXT PRIMARY KEY,
      parent_id TEXT NULL REFERENCES pages(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      icon TEXT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      is_trashed INTEGER NOT NULL DEFAULT 0 CHECK (is_trashed IN (0, 1)),
      trashed_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_pages_parent_id ON pages(parent_id)`,
    `CREATE INDEX idx_pages_is_trashed ON pages(is_trashed)`,
    `CREATE INDEX idx_pages_parent_position ON pages(parent_id, position)`,
    `CREATE TABLE page_contents (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      schema_version INTEGER NOT NULL DEFAULT 1,
      content_json TEXT NOT NULL,
      plain_text TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE favorites (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_favorites_position ON favorites(position)`,
    `CREATE TABLE recent_pages (
      page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
      visited_at TEXT NOT NULL
    )`,
    `CREATE INDEX idx_recent_pages_visited_at ON recent_pages(visited_at)`,
  ],
};
