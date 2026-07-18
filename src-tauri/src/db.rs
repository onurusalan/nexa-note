//! Phase A: a narrow, structurally-guaranteed transactional boundary for
//! page mutations that write more than one row/table atomically.
//!
//! ## Why this exists
//!
//! Production SQL access from the frontend goes through
//! `@tauri-apps/plugin-sql`, which opens SQLite via a real `sqlx` connection
//! pool (`max_connections` = 10 by default) on the Rust side. Every
//! `execute()`/`select()` IPC call independently acquires *some* pooled
//! connection, runs its statement, and releases it back — there is no
//! session affinity between calls. `src/db/callQueue.ts` strictly serializes
//! those IPC calls in FIFO order on the JS side, which in practice makes the
//! pool very likely to keep handing back the same recently-released
//! connection (many pool implementations, including sqlx's, prefer the most
//! recently idle connection) — but that is pool implementation behavior,
//! not a documented contract. A manually-managed multi-statement
//! transaction (`BEGIN`, one or more statements, `COMMIT`, each a *separate*
//! IPC call) has no structural guarantee that every statement lands on the
//! same physical connection. When it doesn't, statements after `BEGIN`
//! silently run in autocommit mode on a different connection (so they still
//! individually apply), and `COMMIT` itself fails with `"cannot commit - no
//! transaction is active"` on yet another connection — turning a
//! multi-write operation into a set of independently-committed writes with
//! no real atomicity, and surfacing a confusing failure even when every
//! write actually landed.
//!
//! This module sidesteps the pool entirely for the operations where that
//! gap actually matters: genuine multi-statement atomic writes (page
//! creation, which inserts both a `pages` and a `page_contents` row;
//! cascading Trash restore, which can touch both a reparent `UPDATE` and a
//! cascade `UPDATE`). It holds one dedicated `rusqlite::Connection` behind a
//! `Mutex`, opened once against the exact same on-disk file the SQL plugin
//! uses (same app-data directory, same `nexanote.db` filename — see
//! `db_path` below), and runs each multi-statement operation as a single
//! `rusqlite::Transaction` acquired and committed entirely inside one Tauri
//! command invocation. No IPC round-trip happens between `BEGIN` and
//! `COMMIT`, so there is nothing for the frontend's serialization to race.
//!
//! Simple single-statement reads and single-row writes (rename, move,
//! favorite, recent-page tracking, content save) remain on the existing
//! `@tauri-apps/plugin-sql` path — a lone statement is atomic on whichever
//! connection it lands on, so the pool-affinity gap does not apply to them.
//! See docs/PERSISTENCE_ARCHITECTURE.md for the full inventory and
//! rationale.
//!
//! ## What this module deliberately does NOT do
//!
//! It does not expose a generic `execute_sql` command — every command here
//! accepts typed, validated input and performs one specific, named domain
//! operation. It does not replace the SQL plugin; both connect to the same
//! file and coexist safely under SQLite's own file locking (the migration
//! runner already sets `journal_mode = WAL`, which is what makes one
//! writer connection and other reader/writer connections from a second
//! connection safe within the same OS process).

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// `page_contents.schema_version` for newly created pages. Must match
/// `PAGE_CONTENT_SCHEMA_VERSION` in `src/domain/page.ts` — both represent
/// the same "empty document" bootstrap value written at page-creation time.
const PAGE_CONTENT_SCHEMA_VERSION: i64 = 1;
/// Must match `EMPTY_PAGE_CONTENT_JSON` (`JSON.stringify([])`) in
/// `src/domain/page.ts`.
const EMPTY_PAGE_CONTENT_JSON: &str = "[]";

pub struct DbState(pub Mutex<Connection>);

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "database_permission_failure".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|_| "database_permission_failure".to_string())?;
    // Same bare filename `TauriSqlDriver` connects to via `sqlite:nexanote.db`
    // (see src/db/client.ts DATABASE_FILE_NAME / src/db/tauriSqlDriver.ts) —
    // both connections must resolve to the identical file, never a second
    // accidental database.
    Ok(dir.join("nexanote.db"))
}

/// Opens the dedicated transactional connection. Called once at app setup;
/// the resulting `Connection` is held for the process lifetime behind
/// `DbState`'s mutex. Does not run migrations itself — by the time any
/// command in this module is invoked, the frontend bootstrap
/// (`RepositoryContext`) has already run `runMigrations` over the SQL
/// plugin's own connection to this same file, so the tables this module
/// queries already exist.
pub fn open_connection(app: &AppHandle) -> Result<Connection, String> {
    let conn =
        Connection::open(db_path(app)?).map_err(|_| "database_connection_failure".to_string())?;
    conn.pragma_update(None, "foreign_keys", true)
        .map_err(|_| "database_connection_failure".to_string())?;
    conn.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "database_connection_failure".to_string())?;
    Ok(conn)
}

fn now_iso() -> String {
    // `SecondsFormat::Millis` + `use_z = true` matches `Date.prototype.toISOString()`
    // exactly (`YYYY-MM-DDTHH:mm:ss.sssZ`), satisfying `isoTimestampSchema`
    // (`z.string().datetime()`) on the TS side.
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// Mirrors `pageRowSchema` (`src/domain/page.ts`) field-for-field —
/// deliberately raw snake_case, not camelCase, so the exact same Zod schema
/// that validates SQL-plugin-sourced rows also validates rows returned by
/// these commands with no adapter-side reshaping.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct PageRowDto {
    pub id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub icon: Option<String>,
    pub position: i64,
    pub is_trashed: i64,
    pub trashed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

fn row_to_dto(row: &rusqlite::Row) -> rusqlite::Result<PageRowDto> {
    Ok(PageRowDto {
        id: row.get("id")?,
        parent_id: row.get("parent_id")?,
        title: row.get("title")?,
        icon: row.get("icon")?,
        position: row.get("position")?,
        is_trashed: row.get("is_trashed")?,
        trashed_at: row.get("trashed_at")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

fn fetch_page(tx: &Transaction, id: &str) -> Result<Option<PageRowDto>, String> {
    tx.query_row("SELECT * FROM pages WHERE id = ?1", params![id], row_to_dto)
        .optional()
        .map_err(|_| "database_query_failure".to_string())
}

fn next_sibling_position(tx: &Transaction, parent_id: Option<&str>) -> Result<i64, String> {
    tx.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM pages WHERE parent_id IS ?1",
        params![parent_id],
        |row| row.get(0),
    )
    .map_err(|_| "database_query_failure".to_string())
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreatePageWithContentInput {
    pub parent_id: Option<String>,
    pub title: String,
    pub icon: Option<String>,
}

/// Atomically inserts a `pages` row and its initial empty `page_contents`
/// row. Mirrors `createPageImpl` in `src/repositories/pageRepository.ts`
/// (parent-existence/trashed validation, sibling position assignment) but
/// runs both `INSERT`s inside one real `rusqlite::Transaction` so a failure
/// on the second `INSERT` (e.g. an unexpected constraint violation) can
/// never leave an orphan `pages` row with no matching content — see this
/// module's top-level doc comment for why that guarantee does not otherwise
/// hold across separate SQL-plugin IPC calls.
#[tauri::command]
pub fn create_page_with_content(
    state: tauri::State<DbState>,
    input: CreatePageWithContentInput,
) -> Result<PageRowDto, String> {
    // Title validation (length bound, etc.) already happened in
    // `src/repositories/pageRepository.ts` before this command was
    // invoked — `pageTitleSchema` is the single source of truth for that
    // rule, so it is not duplicated here.
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    if let Some(parent_id) = &input.parent_id {
        match fetch_page(&tx, parent_id)? {
            None => return Err("parent_not_found".to_string()),
            Some(parent) if parent.is_trashed != 0 => {
                return Err("invalid_parent_trashed".to_string())
            }
            Some(_) => {}
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let now = now_iso();
    let position = next_sibling_position(&tx, input.parent_id.as_deref())?;

    tx.execute(
        "INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, NULL, ?6, ?6)",
        params![id, input.parent_id, input.title, input.icon, position, now],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    tx.execute(
        "INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
         VALUES (?1, ?2, ?3, '', ?4)",
        params![
            id,
            PAGE_CONTENT_SCHEMA_VERSION,
            EMPTY_PAGE_CONTENT_JSON,
            now
        ],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let page = fetch_page(&tx, &id)?.ok_or_else(|| "database_write_failure".to_string())?;
    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;
    Ok(page)
}

/// Atomically restores a trashed page and its whole trashed subtree
/// (cascade-restore, mirroring the cascade-trash policy), optionally
/// reparenting to root first if the original parent no longer exists or is
/// itself still trashed. Mirrors `restorePageImpl` in
/// `src/repositories/pageRepository.ts`. Idempotent: restoring an
/// already-active page returns it unchanged.
#[tauri::command]
pub fn restore_page_cascade(
    state: tauri::State<DbState>,
    page_id: String,
) -> Result<PageRowDto, String> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    let page = fetch_page(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;
    if page.is_trashed == 0 {
        tx.commit()
            .map_err(|_| "database_transaction_failure".to_string())?;
        return Ok(page); // already active: idempotent no-op, matches TS behavior
    }

    let mut target_parent_id = page.parent_id.clone();
    if let Some(parent_id) = &page.parent_id {
        let parent_still_valid = matches!(
            fetch_page(&tx, parent_id)?,
            Some(ref parent) if parent.is_trashed == 0
        );
        if !parent_still_valid {
            target_parent_id = None;
        }
    }

    let now = now_iso();
    if target_parent_id != page.parent_id {
        tx.execute(
            "UPDATE pages SET parent_id = ?1 WHERE id = ?2",
            params![target_parent_id, page_id],
        )
        .map_err(|_| "database_write_failure".to_string())?;
    }

    tx.execute(
        "WITH RECURSIVE descendants(id) AS (
           SELECT id FROM pages WHERE id = ?1
           UNION ALL
           SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
         )
         UPDATE pages SET is_trashed = 0, trashed_at = NULL, updated_at = ?2
         WHERE id IN (SELECT id FROM descendants)",
        params![page_id, now],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let result = fetch_page(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;
    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh on-disk temp SQLite file with the exact `pages`/`page_contents`
    /// schema from migration 0001, so these tests exercise the real
    /// recursive-CTE/foreign-key/transaction behavior — not a mock. Dropped
    /// (file removed) at the end of each test.
    struct TempDb {
        path: PathBuf,
    }
    impl TempDb {
        fn new() -> Self {
            let path = std::env::temp_dir()
                .join(format!("nexanote-db-test-{}.sqlite", uuid::Uuid::new_v4()));
            let conn = Connection::open(&path).unwrap();
            conn.pragma_update(None, "foreign_keys", true).unwrap();
            conn.execute_batch(
                "CREATE TABLE pages (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT NULL REFERENCES pages(id) ON DELETE CASCADE,
                    title TEXT NOT NULL DEFAULT '',
                    icon TEXT NULL,
                    position INTEGER NOT NULL DEFAULT 0,
                    is_trashed INTEGER NOT NULL DEFAULT 0 CHECK (is_trashed IN (0, 1)),
                    trashed_at TEXT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE page_contents (
                    page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
                    schema_version INTEGER NOT NULL DEFAULT 1,
                    content_json TEXT NOT NULL,
                    plain_text TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );",
            )
            .unwrap();
            TempDb { path }
        }
        fn connect(&self) -> Connection {
            let conn = Connection::open(&self.path).unwrap();
            conn.pragma_update(None, "foreign_keys", true).unwrap();
            conn
        }
    }
    impl Drop for TempDb {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
        }
    }

    fn create(
        conn: &mut Connection,
        parent_id: Option<&str>,
        title: &str,
    ) -> Result<PageRowDto, String> {
        let tx = conn.transaction().unwrap();
        let input = CreatePageWithContentInput {
            parent_id: parent_id.map(|s| s.to_string()),
            title: title.to_string(),
            icon: None,
        };
        let result = (|| -> Result<PageRowDto, String> {
            if let Some(pid) = &input.parent_id {
                match fetch_page(&tx, pid)? {
                    None => return Err("parent_not_found".to_string()),
                    Some(p) if p.is_trashed != 0 => {
                        return Err("invalid_parent_trashed".to_string())
                    }
                    Some(_) => {}
                }
            }
            let id = uuid::Uuid::new_v4().to_string();
            let now = now_iso();
            let position = next_sibling_position(&tx, input.parent_id.as_deref())?;
            tx.execute(
                "INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, NULL, ?6, ?6)",
                params![id, input.parent_id, input.title, input.icon, position, now],
            ).map_err(|_| "database_write_failure".to_string())?;
            tx.execute(
                "INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
                 VALUES (?1, ?2, ?3, '', ?4)",
                params![id, PAGE_CONTENT_SCHEMA_VERSION, EMPTY_PAGE_CONTENT_JSON, now],
            ).map_err(|_| "database_write_failure".to_string())?;
            fetch_page(&tx, &id)?.ok_or_else(|| "database_write_failure".to_string())
        })();
        match result {
            Ok(page) => {
                tx.commit().unwrap();
                Ok(page)
            }
            Err(e) => {
                let _ = tx.rollback();
                Err(e)
            }
        }
    }

    #[test]
    fn creating_a_root_page_inserts_both_rows_atomically() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Root").unwrap();
        assert_eq!(page.title, "Root");
        assert!(page.parent_id.is_none());

        let content_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_contents WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            content_count, 1,
            "page_contents row must exist for the new page"
        );
    }

    #[test]
    fn creating_under_a_nonexistent_parent_leaves_no_orphan_rows() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let err = create(&mut conn, Some("does-not-exist"), "Orphan").unwrap_err();
        assert_eq!(err, "parent_not_found");

        let page_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
            .unwrap();
        let content_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_contents", [], |r| r.get(0))
            .unwrap();
        assert_eq!(page_count, 0, "no pages row should have been left behind");
        assert_eq!(
            content_count, 0,
            "no page_contents row should have been left behind"
        );
    }

    #[test]
    fn a_failure_after_the_first_insert_rolls_back_the_first_insert_too() {
        let db = TempDb::new();
        let mut conn = db.connect();

        // Force the second INSERT to fail by pre-inserting a page_contents
        // row that collides with the id the transaction is about to use is
        // impractical (ids are random uuids); instead directly exercise the
        // rollback path by simulating a mid-transaction failure: insert the
        // pages row, then attempt a page_contents insert that violates the
        // NOT NULL constraint on content_json, and confirm the pages insert
        // does not survive the rollback.
        let tx = conn.transaction().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let now = now_iso();
        tx.execute(
            "INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
             VALUES (?1, NULL, 'Doomed', NULL, 0, 0, NULL, ?2, ?2)",
            params![id, now],
        ).unwrap();
        let second_insert = tx.execute(
            "INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
             VALUES (?1, 1, NULL, '', ?2)",
            params![id, now],
        );
        assert!(second_insert.is_err(), "NOT NULL content_json must fail");
        tx.rollback().unwrap();

        let page_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            page_count, 0,
            "the first INSERT must not survive rollback of the whole transaction"
        );
    }

    #[test]
    fn creating_under_a_trashed_parent_is_rejected_and_leaves_no_rows() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let parent = create(&mut conn, None, "Parent").unwrap();
        conn.execute(
            "UPDATE pages SET is_trashed = 1, trashed_at = ?1 WHERE id = ?2",
            params![now_iso(), parent.id],
        )
        .unwrap();

        let err = create(&mut conn, Some(&parent.id), "Child").unwrap_err();
        assert_eq!(err, "invalid_parent_trashed");

        let page_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            page_count, 1,
            "only the parent should exist, no orphan child"
        );
    }

    #[test]
    fn sibling_positions_are_assigned_sequentially() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let a = create(&mut conn, None, "A").unwrap();
        let b = create(&mut conn, None, "B").unwrap();
        let c = create(&mut conn, None, "C").unwrap();
        assert_eq!(a.position, 0);
        assert_eq!(b.position, 1);
        assert_eq!(c.position, 2);
    }

    /// The guarantee this whole module exists for: multiple genuinely
    /// concurrent callers (real OS threads here, standing in for multiple
    /// in-flight Tauri command invocations in production) each running the
    /// full create-page-with-content transaction against one shared
    /// connection must never interleave — every thread's transaction is
    /// entirely serialized by the `Mutex<Connection>` (`DbState`), so every
    /// create either fully commits (both rows) or doesn't run yet; there is
    /// no window where one thread's `BEGIN` lands between another's
    /// statements. Uses `std::sync::Mutex<Connection>` directly (the same
    /// type `DbState` wraps) rather than going through a Tauri command,
    /// since commands need a running `AppHandle`.
    #[test]
    fn concurrent_threads_creating_pages_never_corrupt_or_interleave_state() {
        use std::sync::Arc;
        use std::thread;

        let db = TempDb::new();
        let shared = Arc::new(Mutex::new(db.connect()));
        let thread_count = 8;

        let handles: Vec<_> = (0..thread_count)
            .map(|i| {
                let shared = Arc::clone(&shared);
                thread::spawn(move || {
                    let mut conn = shared.lock().unwrap();
                    create(&mut conn, None, &format!("Thread {i}")).unwrap()
                })
            })
            .collect();

        let mut created_ids = std::collections::HashSet::new();
        for handle in handles {
            let page = handle.join().expect("thread must not panic");
            created_ids.insert(page.id);
        }
        assert_eq!(
            created_ids.len(),
            thread_count,
            "every thread must have created a distinct page"
        );

        let conn = shared.lock().unwrap();
        let page_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
            .unwrap();
        let content_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_contents", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            page_count, thread_count as i64,
            "no lost or duplicated pages rows"
        );
        assert_eq!(
            content_count, thread_count as i64,
            "every pages row must have exactly one matching page_contents row — no orphans from interleaving"
        );

        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
    }

    fn restore(conn: &mut Connection, page_id: &str) -> Result<PageRowDto, String> {
        let tx = conn.transaction().unwrap();
        let result = (|| -> Result<PageRowDto, String> {
            let page = fetch_page(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            if page.is_trashed == 0 {
                return Ok(page);
            }
            let mut target_parent_id = page.parent_id.clone();
            if let Some(parent_id) = &page.parent_id {
                let parent_still_valid = matches!(
                    fetch_page(&tx, parent_id)?,
                    Some(ref parent) if parent.is_trashed == 0
                );
                if !parent_still_valid {
                    target_parent_id = None;
                }
            }
            let now = now_iso();
            if target_parent_id != page.parent_id {
                tx.execute(
                    "UPDATE pages SET parent_id = ?1 WHERE id = ?2",
                    params![target_parent_id, page_id],
                )
                .map_err(|_| "database_write_failure".to_string())?;
            }
            tx.execute(
                "WITH RECURSIVE descendants(id) AS (
                   SELECT id FROM pages WHERE id = ?1
                   UNION ALL
                   SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
                 )
                 UPDATE pages SET is_trashed = 0, trashed_at = NULL, updated_at = ?2
                 WHERE id IN (SELECT id FROM descendants)",
                params![page_id, now],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            fetch_page(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())
        })();
        match result {
            Ok(page) => {
                tx.commit().unwrap();
                Ok(page)
            }
            Err(e) => {
                let _ = tx.rollback();
                Err(e)
            }
        }
    }

    fn trash_cascade(conn: &Connection, page_id: &str) {
        let now = now_iso();
        conn.execute(
            "WITH RECURSIVE descendants(id) AS (
               SELECT id FROM pages WHERE id = ?1
               UNION ALL
               SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
             )
             UPDATE pages SET is_trashed = 1, trashed_at = ?2, updated_at = ?2
             WHERE id IN (SELECT id FROM descendants)",
            params![page_id, now],
        )
        .unwrap();
    }

    #[test]
    fn restoring_a_trashed_subtree_restores_every_descendant() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let parent = create(&mut conn, None, "Parent").unwrap();
        let child = create(&mut conn, Some(&parent.id), "Child").unwrap();
        let grandchild = create(&mut conn, Some(&child.id), "Grandchild").unwrap();

        trash_cascade(&conn, &parent.id);
        let restored = restore(&mut conn, &parent.id).unwrap();
        assert_eq!(restored.is_trashed, 0);

        let child_is_trashed: i64 = conn
            .query_row(
                "SELECT is_trashed FROM pages WHERE id = ?1",
                params![child.id],
                |r| r.get(0),
            )
            .unwrap();
        let grandchild_is_trashed: i64 = conn
            .query_row(
                "SELECT is_trashed FROM pages WHERE id = ?1",
                params![grandchild.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(child_is_trashed, 0);
        assert_eq!(grandchild_is_trashed, 0);
    }

    #[test]
    fn restoring_falls_back_to_root_when_original_parent_still_trashed() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let parent = create(&mut conn, None, "Parent").unwrap();
        let child = create(&mut conn, Some(&parent.id), "Child").unwrap();

        trash_cascade(&conn, &parent.id); // trashes parent + child together
                                          // parent stays trashed; only the child is restored directly
        let restored = restore(&mut conn, &child.id).unwrap();
        assert!(
            restored.parent_id.is_none(),
            "child should fall back to root since its parent is still trashed"
        );
        assert_eq!(restored.is_trashed, 0);
    }

    #[test]
    fn restoring_an_already_active_page_is_a_no_op() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Active").unwrap();
        let restored = restore(&mut conn, &page.id).unwrap();
        assert_eq!(restored, page);
    }

    #[test]
    fn restoring_an_unknown_page_id_fails_cleanly() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let err = restore(&mut conn, "does-not-exist").unwrap_err();
        assert_eq!(err, "page_not_found");
    }

    #[test]
    fn a_rolled_back_transaction_releases_the_connection_for_the_next_operation() {
        let db = TempDb::new();
        let mut conn = db.connect();
        // First operation fails and rolls back...
        let _ = create(&mut conn, Some("missing"), "Doomed");
        // ...but the connection must still be usable immediately afterward.
        let page = create(&mut conn, None, "Fine").unwrap();
        assert_eq!(page.title, "Fine");
    }

    #[test]
    fn database_integrity_check_passes_after_a_sequence_of_operations() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let a = create(&mut conn, None, "A").unwrap();
        let _b = create(&mut conn, Some(&a.id), "B").unwrap();
        trash_cascade(&conn, &a.id);
        restore(&mut conn, &a.id).unwrap();

        let result: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(result, "ok");

        let fk_violations: i64 = conn
            .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(fk_violations, 0);
    }
}
