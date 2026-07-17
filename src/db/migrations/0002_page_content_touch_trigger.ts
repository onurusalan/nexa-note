import type { Migration } from "./types";

/**
 * Phase 2A: adds a trigger so saving page body content
 * (`page_contents.content_json`/`plain_text`) automatically bumps
 * `pages.updated_at` to match — without the application needing a second
 * `UPDATE pages ...` call.
 *
 * This exists specifically to keep `savePageContent` a single `execute()`
 * call. See docs/EDITOR_ARCHITECTURE.md "Save Concurrency and Atomicity":
 * `@tauri-apps/plugin-sql` uses a real connection pool with no session
 * affinity across separate IPC calls (see docs/ARCHITECTURE.md "Runtime
 * Diagnostics"), so a second app-level `UPDATE pages ...` statement would
 * reintroduce exactly the class of bug that hotfix fixed, unless carefully
 * wrapped in `withTransaction` (which itself only stays safe because of
 * `TauriSqlDriver`'s `CallQueue` serialization). Doing it in one statement
 * via a trigger sidesteps the question entirely — SQLite runs the trigger
 * body as part of the same statement execution as the triggering `UPDATE`.
 *
 * No existing data is modified; this migration only adds schema (a
 * trigger definition), so it's safe to apply to any existing user
 * database, including ones with real pages already in them.
 */
export const migration0002PageContentTouchTrigger: Migration = {
  version: 2,
  name: "page_content_touch_trigger",
  up: [
    `CREATE TRIGGER trg_page_contents_touches_page
     AFTER UPDATE OF content_json, plain_text ON page_contents
     FOR EACH ROW
     BEGIN
       UPDATE pages SET updated_at = NEW.updated_at WHERE id = NEW.page_id;
     END`,
  ],
};
