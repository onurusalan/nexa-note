import type { SqlDriver } from "../sqlDriver";
import type { Migration } from "./types";

/**
 * Phase 14 — local SQLite FTS5 search foundation. Two tables, kept in
 * sync explicitly by `searchRepository.ts` (never by triggers — see
 * docs/SEARCH_FTS5_FOUNDATION.md "Schema design" for why a
 * repository-managed, non-external-content design was chosen over
 * FTS5's own external-content/trigger-sync feature: simpler crash
 * consistency, simpler rebuild, and no risk of a trigger silently
 * drifting out of sync with future schema changes):
 *
 * - `search_documents` — the source-of-truth metadata row for every
 *   indexed entity (one row per page/whiteboard actually indexed).
 *   `id` (a plain `INTEGER PRIMARY KEY`, i.e. SQLite's own rowid) is
 *   deliberately reused as the matching FTS5 row's rowid, so a search
 *   hit can be joined back to its metadata with a plain, indexed
 *   `rowid = rowid` join — no separate foreign key column needed.
 * - `search_documents_fts` — the actual FTS5 virtual table
 *   (`title`/`body`/`metadata_text`), tokenized with `unicode61
 *   remove_diacritics 2` for general Unicode/Turkish/Polish text — see
 *   `searchCapabilities.ts`'s `CONFIGURED_TOKENIZER` (kept as one
 *   literal constant, not duplicated here and there).
 *
 * `document_key` (`"<entityType>:<entityId>"` — see
 * `searchTypes.ts`'s `searchDocumentKey`) is namespaced and **never**
 * an Excalidraw element id — see
 * docs/WHITEBOARD_RELEASE_READINESS.md "Template instantiation and
 * shared element ids" for exactly why that distinction matters.
 *
 * FTS5 is verified present in this app's actual bundled SQLite before
 * this migration ever runs in production (see
 * docs/SEARCH_FTS5_FOUNDATION.md "FTS5 capability verification"). It is
 * genuinely absent, however, in one place: the test-only
 * `NodeSqliteDriver` (Node's built-in `node:sqlite`, used by every
 * *other* repository's Vitest suite via `createTestDatabase.ts`, which
 * never touches search) is compiled without FTS5 at this project's
 * Node version. Since this migration is registered globally, it would
 * otherwise fail — and fail *every* test that boots a database through
 * that driver, not just search tests — the same all-or-nothing failure
 * this app's migration runner already applies to any other migration
 * failure. `up` is therefore a capability-checking function (see
 * `Migration.up`'s function form in `types.ts`) rather than a fixed
 * statement list: it always creates the plain (non-FTS5) tables, and
 * only skips `CREATE VIRTUAL TABLE ... USING fts5(...)` if that
 * specific statement reports the module isn't available, re-throwing
 * any other error untouched. This mirrors the same graceful-degradation
 * contract `detectSearchCapabilities`/`getIndexStatusImpl` already use
 * at runtime (report "unavailable", never crash) — it does not change
 * production behavior at all, since production's FTS5 module is always
 * present and this catch branch is never taken there.
 */
export const migration0011SearchFts5: Migration = {
  version: 11,
  name: "search_fts5",
  up: async (driver: SqlDriver) => {
    await driver.execute(`CREATE TABLE search_documents (
      id INTEGER PRIMARY KEY,
      document_key TEXT NOT NULL UNIQUE,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      parent_entity_id TEXT NULL,
      title TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      source_updated_at TEXT NOT NULL,
      indexed_at TEXT NOT NULL,
      is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1))
    )`);
    await driver.execute(`CREATE UNIQUE INDEX idx_search_documents_entity ON search_documents(entity_type, entity_id)`);
    await driver.execute(`CREATE INDEX idx_search_documents_is_deleted ON search_documents(is_deleted)`);
    await driver.execute(`CREATE INDEX idx_search_documents_parent_entity_id ON search_documents(parent_entity_id)`);

    try {
      await driver.execute(`CREATE VIRTUAL TABLE search_documents_fts USING fts5(
        title,
        body,
        metadata_text,
        tokenize = 'unicode61 remove_diacritics 2'
      )`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/no such module/i.test(message)) throw error;
      // Genuinely absent FTS5 module (see doc comment above) — the
      // plain tables above still get created; search simply reports
      // "unavailable" at runtime instead of this migration failing.
    }

    await driver.execute(`CREATE TABLE search_index_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_rebuild_at TEXT NULL
    )`);
    await driver.execute(`INSERT INTO search_index_meta (id, last_rebuild_at) VALUES (1, NULL)`);
  },
};
