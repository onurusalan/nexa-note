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

pub(crate) fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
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

pub(crate) fn now_iso() -> String {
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

// ---------------------------------------------------------------------
// Phase C: version history and crash/interrupted-session recovery.
//
// Every operation below that touches more than one table (a canonical
// save that may also insert a version row and clear a stale recovery
// draft; a restore that snapshots current state, applies historical
// state, and clears a draft) goes through this module for the exact same
// reason page creation/restore do — see this file's top-level doc
// comment. Single-table, single-statement operations (recovery draft
// upsert/discard, reading version/draft lists) stay on the existing
// `@tauri-apps/plugin-sql` path in `src/repositories/*.ts`.
// ---------------------------------------------------------------------

/// Content-hash canonicalization shared with `src/lib/versionHash.ts` —
/// both must independently produce the same hash for the same logical
/// `(title, contentJson, contentSchemaVersion)` triple. Mirrors
/// `JSON.stringify({ title, contentJson, contentSchemaVersion })` byte for
/// byte: `serde_json::to_string` escapes a Rust `&str` the same way V8's
/// `JSON.stringify` escapes a JS string for the standard JSON escape set
/// (quote, backslash, control characters), and the key order/absence of
/// whitespace is fixed here rather than derived from a `HashMap`, so there
/// is no ambiguity to keep in sync.
fn compute_version_hash(title: &str, content_json: &str, content_schema_version: i64) -> String {
    let canonical = format!(
        "{{\"title\":{},\"contentJson\":{},\"contentSchemaVersion\":{}}}",
        serde_json::to_string(title).unwrap_or_default(),
        serde_json::to_string(content_json).unwrap_or_default(),
        content_schema_version
    );
    crate::attachments::sha256_hex(canonical.as_bytes())
}

/// Minimum time between two *automatic* version snapshots for the same
/// page — see docs/VERSION_HISTORY_ARCHITECTURE.md "Automatic Snapshot
/// Policy" for why 5 minutes was chosen (long enough that normal typing
/// bursts never produce more than one snapshot, short enough that a real
/// editing session still accumulates a few historical checkpoints).
const AUTOMATIC_VERSION_COOLDOWN_SECONDS: i64 = 5 * 60;
/// Automatic versions beyond the most recent 100 for a page are pruned
/// after each new automatic snapshot — manual/before_restore/recovered
/// versions are never pruned. See docs/VERSION_HISTORY_ARCHITECTURE.md
/// "Version Retention".
const MAX_AUTOMATIC_VERSIONS_PER_PAGE: i64 = 100;

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PageVersionRowDto {
    pub id: String,
    pub page_id: String,
    pub title: String,
    pub content_json: String,
    pub content_schema_version: i64,
    pub content_hash: String,
    pub source: String,
    pub label: Option<String>,
    pub created_at: String,
    pub created_by_action: Option<String>,
}

fn row_to_version_dto(row: &rusqlite::Row) -> rusqlite::Result<PageVersionRowDto> {
    Ok(PageVersionRowDto {
        id: row.get("id")?,
        page_id: row.get("page_id")?,
        title: row.get("title")?,
        content_json: row.get("content_json")?,
        content_schema_version: row.get("content_schema_version")?,
        content_hash: row.get("content_hash")?,
        source: row.get("source")?,
        label: row.get("label")?,
        created_at: row.get("created_at")?,
        created_by_action: row.get("created_by_action")?,
    })
}

struct CurrentPageState {
    title: String,
    content_json: String,
    content_schema_version: i64,
    is_trashed: i64,
}

fn fetch_current_state(
    tx: &Transaction,
    page_id: &str,
) -> Result<Option<CurrentPageState>, String> {
    tx.query_row(
        "SELECT p.title, c.content_json, c.schema_version, p.is_trashed
         FROM pages p JOIN page_contents c ON c.page_id = p.id
         WHERE p.id = ?1",
        params![page_id],
        |row| {
            Ok(CurrentPageState {
                title: row.get(0)?,
                content_json: row.get(1)?,
                content_schema_version: row.get(2)?,
                is_trashed: row.get(3)?,
            })
        },
    )
    .optional()
    .map_err(|_| "database_query_failure".to_string())
}

fn fetch_latest_version(
    tx: &Transaction,
    page_id: &str,
) -> Result<Option<PageVersionRowDto>, String> {
    tx.query_row(
        "SELECT * FROM page_versions WHERE page_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 1",
        params![page_id],
        row_to_version_dto,
    )
    .optional()
    .map_err(|_| "database_query_failure".to_string())
}

fn seconds_between(earlier_iso: &str, later_iso: &str) -> i64 {
    let earlier = chrono::DateTime::parse_from_rfc3339(earlier_iso);
    let later = chrono::DateTime::parse_from_rfc3339(later_iso);
    match (earlier, later) {
        (Ok(e), Ok(l)) => (l - e).num_seconds(),
        // Unparseable timestamps (should not happen — both are written by
        // `now_iso()`) are treated as "cooldown elapsed" so a snapshot is
        // still produced rather than silently, permanently suppressed.
        _ => AUTOMATIC_VERSION_COOLDOWN_SECONDS + 1,
    }
}

/// Bundles `insert_version`'s arguments — clippy's `too_many_arguments`
/// lint (7 max) would otherwise flag the 9 independent fields a
/// `page_versions` row needs beyond its generated `id`/`created_at`.
struct NewVersion<'a> {
    page_id: &'a str,
    title: &'a str,
    content_json: &'a str,
    content_schema_version: i64,
    content_hash: &'a str,
    source: &'a str,
    label: Option<&'a str>,
    created_by_action: Option<&'a str>,
}

fn insert_version(tx: &Transaction, new_version: NewVersion) -> Result<String, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_iso();
    tx.execute(
        "INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            new_version.page_id,
            new_version.title,
            new_version.content_json,
            new_version.content_schema_version,
            new_version.content_hash,
            new_version.source,
            new_version.label,
            now,
            new_version.created_by_action
        ],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    Ok(id)
}

/// Deletes automatic versions for `page_id` beyond the newest
/// `MAX_AUTOMATIC_VERSIONS_PER_PAGE` — never touches manual/
/// before_restore/recovered rows, and never touches the page currently
/// being saved (this always runs after an insert, so there is always at
/// least one automatic version left when there was one before).
fn prune_automatic_versions(tx: &Transaction, page_id: &str) -> Result<(), String> {
    tx.execute(
        "DELETE FROM page_versions
         WHERE page_id = ?1 AND source = 'automatic'
         AND id NOT IN (
           SELECT id FROM page_versions
           WHERE page_id = ?1 AND source = 'automatic'
           ORDER BY created_at DESC, id DESC
           LIMIT ?2
         )",
        params![page_id, MAX_AUTOMATIC_VERSIONS_PER_PAGE],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    Ok(())
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SavePageContentVersionedInput {
    pub page_id: String,
    pub content_json: String,
    pub content_schema_version: i64,
    /// Derived from `blocks` on the TS side via `extractPlainText` (the
    /// same call `savePageContentImpl` makes) and passed through here —
    /// Rust has no BlockNote block-tree walker of its own, so this can't
    /// be recomputed server-side the way `content_hash` is.
    pub plain_text: String,
    pub editor_session_id: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SavePageContentVersionedResult {
    pub page_id: String,
    pub updated_at: String,
    pub version_created: bool,
    pub version_id: Option<String>,
}

/// The single atomic entry point normal autosave goes through (see
/// `src/hooks/usePageContentAutosave.ts`). In one transaction: validates
/// the page exists and isn't trashed, updates canonical `page_contents`,
/// decides whether an automatic version snapshot is due (content actually
/// changed since the last version, and the 5-minute cooldown has
/// elapsed), inserts one when due, prunes old automatic versions, and
/// clears any recovery draft belonging to the same editor session (this
/// save just persisted that session's latest content canonically, so its
/// draft — if any — is now redundant; an *older* session's draft for the
/// same page, if one somehow existed, is left alone rather than silently
/// discarded). See docs/VERSION_HISTORY_ARCHITECTURE.md "Automatic
/// Snapshot Policy" and docs/BACKUP_AND_RECOVERY.md "Recovery Cleanup
/// Policy".
#[tauri::command]
pub fn save_page_content_versioned(
    state: tauri::State<DbState>,
    input: SavePageContentVersionedInput,
) -> Result<SavePageContentVersionedResult, String> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    let current =
        fetch_current_state(&tx, &input.page_id)?.ok_or_else(|| "page_not_found".to_string())?;
    if current.is_trashed != 0 {
        return Err("page_trashed".to_string());
    }

    let now = now_iso();
    tx.execute(
        "UPDATE page_contents SET schema_version = ?1, content_json = ?2, plain_text = ?3, updated_at = ?4 WHERE page_id = ?5",
        params![
            input.content_schema_version,
            input.content_json,
            input.plain_text,
            now,
            input.page_id
        ],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let content_hash = compute_version_hash(
        &current.title,
        &input.content_json,
        input.content_schema_version,
    );
    let latest = fetch_latest_version(&tx, &input.page_id)?;
    let is_duplicate = latest
        .as_ref()
        .is_some_and(|v| v.content_hash == content_hash && v.title == current.title);
    let cooldown_active = latest
        .as_ref()
        .is_some_and(|v| seconds_between(&v.created_at, &now) < AUTOMATIC_VERSION_COOLDOWN_SECONDS);

    let mut version_id: Option<String> = None;
    if !is_duplicate && !cooldown_active {
        let id = insert_version(
            &tx,
            NewVersion {
                page_id: &input.page_id,
                title: &current.title,
                content_json: &input.content_json,
                content_schema_version: input.content_schema_version,
                content_hash: &content_hash,
                source: "automatic",
                label: None,
                created_by_action: None,
            },
        )?;
        prune_automatic_versions(&tx, &input.page_id)?;
        version_id = Some(id);
    }

    tx.execute(
        "DELETE FROM page_recovery_drafts WHERE page_id = ?1 AND editor_session_id = ?2",
        params![input.page_id, input.editor_session_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;

    Ok(SavePageContentVersionedResult {
        page_id: input.page_id,
        updated_at: now,
        version_created: version_id.is_some(),
        version_id,
    })
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CreateManualVersionInput {
    pub page_id: String,
    pub label: Option<String>,
}

/// Snapshots a page's *current* canonical title+content as an immutable
/// manual version, independent of the automatic cooldown. Skips inserting
/// a duplicate only when the content is unchanged from the immediately
/// preceding version AND no label was given — an identical-content
/// snapshot with a meaningful label (e.g. "Before restructuring" applied
/// right after an automatic snapshot already captured the same bytes) is
/// still worth keeping as a named bookmark. See
/// docs/VERSION_HISTORY_ARCHITECTURE.md "Manual Snapshot Policy".
#[tauri::command]
pub fn create_manual_version(
    state: tauri::State<DbState>,
    input: CreateManualVersionInput,
) -> Result<PageVersionRowDto, String> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    let current =
        fetch_current_state(&tx, &input.page_id)?.ok_or_else(|| "page_not_found".to_string())?;

    let label = input
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(l) = label {
        if l.chars().count() > 120 {
            return Err("version_invalid".to_string());
        }
    }

    let content_hash = compute_version_hash(
        &current.title,
        &current.content_json,
        current.content_schema_version,
    );
    let latest = fetch_latest_version(&tx, &input.page_id)?;
    let is_duplicate = latest
        .as_ref()
        .is_some_and(|v| v.content_hash == content_hash && v.title == current.title);

    if is_duplicate && label.is_none() {
        let existing = latest.expect("is_duplicate implies latest is Some");
        tx.commit()
            .map_err(|_| "database_transaction_failure".to_string())?;
        return Ok(existing);
    }

    let id = insert_version(
        &tx,
        NewVersion {
            page_id: &input.page_id,
            title: &current.title,
            content_json: &current.content_json,
            content_schema_version: current.content_schema_version,
            content_hash: &content_hash,
            source: "manual",
            label,
            created_by_action: None,
        },
    )?;
    let row = tx
        .query_row(
            "SELECT * FROM page_versions WHERE id = ?1",
            params![id],
            row_to_version_dto,
        )
        .map_err(|_| "database_query_failure".to_string())?;
    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;
    Ok(row)
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub page: PageRowDto,
    pub content_json: String,
    pub content_schema_version: i64,
    pub restored_version_id: String,
    pub before_restore_version_id: String,
}

/// Restores a page to a previously-saved historical version. Atomically:
/// snapshots current canonical state as an immutable `before_restore`
/// version (the undo-safety net — restoring *that* version reverses this
/// operation), applies the historical title+content as the new canonical
/// state, and clears any recovery draft for the page (it now refers to a
/// stale base). The selected historical version row itself is never
/// modified. See docs/VERSION_HISTORY_ARCHITECTURE.md "Restore Flow".
#[tauri::command]
pub fn restore_page_version(
    state: tauri::State<DbState>,
    page_id: String,
    version_id: String,
) -> Result<RestoreResult, String> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    let target = tx
        .query_row(
            "SELECT * FROM page_versions WHERE id = ?1 AND page_id = ?2",
            params![version_id, page_id],
            row_to_version_dto,
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?
        .ok_or_else(|| "version_not_found".to_string())?;

    let current =
        fetch_current_state(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;

    let before_hash = compute_version_hash(
        &current.title,
        &current.content_json,
        current.content_schema_version,
    );
    let before_restore_id = insert_version(
        &tx,
        NewVersion {
            page_id: &page_id,
            title: &current.title,
            content_json: &current.content_json,
            content_schema_version: current.content_schema_version,
            content_hash: &before_hash,
            source: "before_restore",
            label: None,
            created_by_action: Some("restore_page_version"),
        },
    )?;

    let now = now_iso();
    tx.execute(
        "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
        params![target.title, now, page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    tx.execute(
        "UPDATE page_contents SET content_json = ?1, schema_version = ?2, updated_at = ?3 WHERE page_id = ?4",
        params![target.content_json, target.content_schema_version, now, page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    tx.execute(
        "DELETE FROM page_recovery_drafts WHERE page_id = ?1",
        params![page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let page = fetch_page(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;
    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;

    Ok(RestoreResult {
        page,
        content_json: target.content_json,
        content_schema_version: target.content_schema_version,
        restored_version_id: target.id,
        before_restore_version_id: before_restore_id,
    })
}

/// Promotes a page's recovery draft (crash/interrupted-session recovery)
/// to canonical state, atomically: snapshots current canonical state as
/// `before_restore`, applies the draft's title+content as canonical,
/// records a `recovered` version for the newly-canonical state, and
/// deletes the draft row. See docs/BACKUP_AND_RECOVERY.md "Recovery
/// Restore".
#[tauri::command]
pub fn restore_recovery_draft(
    state: tauri::State<DbState>,
    page_id: String,
) -> Result<RestoreResult, String> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let tx = conn
        .transaction()
        .map_err(|_| "database_transaction_failure".to_string())?;

    let draft = tx
        .query_row(
            "SELECT title, content_json, content_schema_version, content_hash FROM page_recovery_drafts WHERE page_id = ?1",
            params![page_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?
        .ok_or_else(|| "recovery_not_found".to_string())?;
    let (draft_title, draft_content_json, draft_schema_version, draft_hash) = draft;

    let current =
        fetch_current_state(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;

    let before_hash = compute_version_hash(
        &current.title,
        &current.content_json,
        current.content_schema_version,
    );
    let before_restore_id = insert_version(
        &tx,
        NewVersion {
            page_id: &page_id,
            title: &current.title,
            content_json: &current.content_json,
            content_schema_version: current.content_schema_version,
            content_hash: &before_hash,
            source: "before_restore",
            label: None,
            created_by_action: Some("restore_recovery_draft"),
        },
    )?;

    let now = now_iso();
    tx.execute(
        "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
        params![draft_title, now, page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    tx.execute(
        "UPDATE page_contents SET content_json = ?1, schema_version = ?2, updated_at = ?3 WHERE page_id = ?4",
        params![draft_content_json, draft_schema_version, now, page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let recovered_id = insert_version(
        &tx,
        NewVersion {
            page_id: &page_id,
            title: &draft_title,
            content_json: &draft_content_json,
            content_schema_version: draft_schema_version,
            content_hash: &draft_hash,
            source: "recovered",
            label: None,
            created_by_action: Some("restore_recovery_draft"),
        },
    )?;

    tx.execute(
        "DELETE FROM page_recovery_drafts WHERE page_id = ?1",
        params![page_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    let page = fetch_page(&tx, &page_id)?.ok_or_else(|| "page_not_found".to_string())?;
    tx.commit()
        .map_err(|_| "database_transaction_failure".to_string())?;

    Ok(RestoreResult {
        page,
        content_json: draft_content_json,
        content_schema_version: draft_schema_version,
        restored_version_id: recovered_id,
        before_restore_version_id: before_restore_id,
    })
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
                );
                CREATE TABLE page_versions (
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
                );
                CREATE TABLE page_recovery_drafts (
                    page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    content_json TEXT NOT NULL,
                    content_schema_version INTEGER NOT NULL,
                    content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
                    editor_session_id TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    base_saved_hash TEXT NULL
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

    // -------------------------------------------------------------
    // Phase C: version history and recovery. Mirrors the file's own
    // `create`/`restore` test-helper convention above — these wrap the
    // same shared private helpers (`fetch_current_state`,
    // `insert_version`, `prune_automatic_versions`, ...) the real
    // `#[tauri::command]` functions use, since a bare `Connection` (no
    // running `AppHandle`) can't construct a `tauri::State`.
    // -------------------------------------------------------------

    fn save_versioned(
        conn: &mut Connection,
        page_id: &str,
        content_json: &str,
        schema_version: i64,
        editor_session_id: &str,
    ) -> Result<SavePageContentVersionedResult, String> {
        let tx = conn.transaction().unwrap();
        let result = (|| -> Result<SavePageContentVersionedResult, String> {
            let current =
                fetch_current_state(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            if current.is_trashed != 0 {
                return Err("page_trashed".to_string());
            }
            let now = now_iso();
            tx.execute(
                "UPDATE page_contents SET schema_version = ?1, content_json = ?2, updated_at = ?3 WHERE page_id = ?4",
                params![schema_version, content_json, now, page_id],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            let content_hash = compute_version_hash(&current.title, content_json, schema_version);
            let latest = fetch_latest_version(&tx, page_id)?;
            let is_duplicate = latest
                .as_ref()
                .is_some_and(|v| v.content_hash == content_hash && v.title == current.title);
            let cooldown_active = latest.as_ref().is_some_and(|v| {
                seconds_between(&v.created_at, &now) < AUTOMATIC_VERSION_COOLDOWN_SECONDS
            });
            let mut version_id = None;
            if !is_duplicate && !cooldown_active {
                let id = insert_version(
                    &tx,
                    NewVersion {
                        page_id,
                        title: &current.title,
                        content_json,
                        content_schema_version: schema_version,
                        content_hash: &content_hash,
                        source: "automatic",
                        label: None,
                        created_by_action: None,
                    },
                )?;
                prune_automatic_versions(&tx, page_id)?;
                version_id = Some(id);
            }
            tx.execute(
                "DELETE FROM page_recovery_drafts WHERE page_id = ?1 AND editor_session_id = ?2",
                params![page_id, editor_session_id],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            Ok(SavePageContentVersionedResult {
                page_id: page_id.to_string(),
                updated_at: now,
                version_created: version_id.is_some(),
                version_id,
            })
        })();
        match result {
            Ok(r) => {
                tx.commit().unwrap();
                Ok(r)
            }
            Err(e) => {
                let _ = tx.rollback();
                Err(e)
            }
        }
    }

    /// Backdates the most recent version's `created_at` so cooldown-based
    /// tests don't need to sleep for 5 real minutes.
    fn backdate_latest_version(conn: &Connection, page_id: &str, seconds_ago: i64) {
        let ts = (chrono::Utc::now() - chrono::Duration::seconds(seconds_ago))
            .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        conn.execute(
            "UPDATE page_versions SET created_at = ?1 WHERE id = (
               SELECT id FROM page_versions WHERE page_id = ?2 ORDER BY created_at DESC, id DESC LIMIT 1
             )",
            params![ts, page_id],
        )
        .unwrap();
    }

    #[test]
    fn first_save_creates_an_automatic_version() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        let result = save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        assert!(result.version_created);
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn saving_identical_content_again_does_not_create_a_duplicate_version() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        backdate_latest_version(&conn, &page.id, 1000); // clear cooldown so dedup (not cooldown) is what's tested
        let second = save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        assert!(!second.version_created);
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn a_second_distinct_save_within_the_cooldown_window_does_not_create_a_version() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        // No backdate: the first version is "just now", well inside cooldown.
        let second = save_versioned(&mut conn, &page.id, "[\"b\"]", 1, "session-1").unwrap();
        assert!(
            !second.version_created,
            "distinct content within cooldown must still be suppressed"
        );
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
        // But the canonical content itself was still updated.
        let stored: String = conn
            .query_row(
                "SELECT content_json FROM page_contents WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(stored, "[\"b\"]");
    }

    #[test]
    fn distinct_content_after_the_cooldown_elapses_creates_a_second_version() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        backdate_latest_version(&conn, &page.id, AUTOMATIC_VERSION_COOLDOWN_SECONDS + 10);
        let second = save_versioned(&mut conn, &page.id, "[\"b\"]", 1, "session-1").unwrap();
        assert!(second.version_created);
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn saving_a_trashed_page_is_rejected() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        trash_cascade(&conn, &page.id);
        let err = save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap_err();
        assert_eq!(err, "page_trashed");
    }

    #[test]
    fn a_matching_editor_session_recovery_draft_is_cleared_after_save() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        conn.execute(
            "INSERT INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
             VALUES (?1, 'Page', '[\"draft\"]', 1, ?2, 'session-1', ?3, NULL)",
            params![page.id, "a".repeat(64), now_iso()],
        )
        .unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-1").unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_recovery_drafts WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn an_older_editor_sessions_recovery_draft_is_not_cleared_by_a_newer_sessions_save() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        conn.execute(
            "INSERT INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
             VALUES (?1, 'Page', '[\"draft\"]', 1, ?2, 'session-OLD', ?3, NULL)",
            params![page.id, "a".repeat(64), now_iso()],
        )
        .unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "session-NEW").unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_recovery_drafts WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1, "a different session's draft must survive");
    }

    #[test]
    fn automatic_versions_beyond_the_retention_limit_are_pruned_but_manual_versions_are_kept() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();

        // Insert one manual version directly (outside cooldown/dedup logic).
        {
            let tx = conn.transaction().unwrap();
            insert_version(
                &tx,
                NewVersion {
                    page_id: &page.id,
                    title: "Page",
                    content_json: "[\"manual\"]",
                    content_schema_version: 1,
                    content_hash: &"m".repeat(64),
                    source: "manual",
                    label: Some("Keep me"),
                    created_by_action: None,
                },
            )
            .unwrap();
            tx.commit().unwrap();
        }

        // Simulate MAX_AUTOMATIC_VERSIONS_PER_PAGE + 5 automatic versions,
        // each already past cooldown relative to the last, by inserting
        // and backdating directly (bypassing the real 5-minute wait).
        for i in 0..(MAX_AUTOMATIC_VERSIONS_PER_PAGE + 5) {
            let tx = conn.transaction().unwrap();
            let hash = format!("{:064x}", i);
            insert_version(
                &tx,
                NewVersion {
                    page_id: &page.id,
                    title: "Page",
                    content_json: &format!("[\"{i}\"]"),
                    content_schema_version: 1,
                    content_hash: &hash,
                    source: "automatic",
                    label: None,
                    created_by_action: None,
                },
            )
            .unwrap();
            prune_automatic_versions(&tx, &page.id).unwrap();
            tx.commit().unwrap();
        }

        let automatic_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1 AND source = 'automatic'",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(automatic_count, MAX_AUTOMATIC_VERSIONS_PER_PAGE);

        let manual_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1 AND source = 'manual'",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(manual_count, 1, "manual version must never be pruned");
    }

    fn restore_version(
        conn: &mut Connection,
        page_id: &str,
        version_id: &str,
    ) -> Result<RestoreResult, String> {
        let tx = conn.transaction().unwrap();
        let result = (|| -> Result<RestoreResult, String> {
            let target = tx
                .query_row(
                    "SELECT * FROM page_versions WHERE id = ?1 AND page_id = ?2",
                    params![version_id, page_id],
                    row_to_version_dto,
                )
                .optional()
                .map_err(|_| "database_query_failure".to_string())?
                .ok_or_else(|| "version_not_found".to_string())?;
            let current =
                fetch_current_state(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            let before_hash = compute_version_hash(
                &current.title,
                &current.content_json,
                current.content_schema_version,
            );
            let before_restore_id = insert_version(
                &tx,
                NewVersion {
                    page_id,
                    title: &current.title,
                    content_json: &current.content_json,
                    content_schema_version: current.content_schema_version,
                    content_hash: &before_hash,
                    source: "before_restore",
                    label: None,
                    created_by_action: Some("restore_page_version"),
                },
            )?;
            let now = now_iso();
            tx.execute(
                "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
                params![target.title, now, page_id],
            )
            .unwrap();
            tx.execute(
                "UPDATE page_contents SET content_json = ?1, schema_version = ?2, updated_at = ?3 WHERE page_id = ?4",
                params![target.content_json, target.content_schema_version, now, page_id],
            ).unwrap();
            tx.execute(
                "DELETE FROM page_recovery_drafts WHERE page_id = ?1",
                params![page_id],
            )
            .unwrap();
            let page = fetch_page(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            Ok(RestoreResult {
                page,
                content_json: target.content_json,
                content_schema_version: target.content_schema_version,
                restored_version_id: target.id,
                before_restore_version_id: before_restore_id,
            })
        })();
        match result {
            Ok(r) => {
                tx.commit().unwrap();
                Ok(r)
            }
            Err(e) => {
                let _ = tx.rollback();
                Err(e)
            }
        }
    }

    #[test]
    fn restoring_a_version_applies_its_content_and_creates_a_before_restore_snapshot() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Original Title").unwrap();
        save_versioned(&mut conn, &page.id, "[\"first\"]", 1, "s1").unwrap();
        let first_version_id: String = conn
            .query_row(
                "SELECT id FROM page_versions WHERE page_id = ?1 ORDER BY created_at DESC LIMIT 1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        backdate_latest_version(&conn, &page.id, AUTOMATIC_VERSION_COOLDOWN_SECONDS + 10);
        save_versioned(&mut conn, &page.id, "[\"second\"]", 1, "s1").unwrap();

        let result = restore_version(&mut conn, &page.id, &first_version_id).unwrap();
        assert_eq!(result.content_json, "[\"first\"]");

        let stored: String = conn
            .query_row(
                "SELECT content_json FROM page_contents WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            stored, "[\"first\"]",
            "canonical content must now match the restored version"
        );

        let before_restore_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1 AND source = 'before_restore'",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(before_restore_count, 1);

        // The restored-from version row itself is untouched.
        let original_still_intact: String = conn
            .query_row(
                "SELECT content_json FROM page_versions WHERE id = ?1",
                params![first_version_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(original_still_intact, "[\"first\"]");
    }

    #[test]
    fn restoring_an_unknown_version_id_fails_and_leaves_canonical_content_untouched() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        save_versioned(&mut conn, &page.id, "[\"a\"]", 1, "s1").unwrap();

        let err = restore_version(&mut conn, &page.id, "does-not-exist").unwrap_err();
        assert_eq!(err, "version_not_found");

        let stored: String = conn
            .query_row(
                "SELECT content_json FROM page_contents WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            stored, "[\"a\"]",
            "a failed restore must not change canonical content"
        );

        let version_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            version_count, 1,
            "a failed restore must not have inserted a before_restore row"
        );
    }

    fn restore_draft(conn: &mut Connection, page_id: &str) -> Result<RestoreResult, String> {
        let tx = conn.transaction().unwrap();
        let result = (|| -> Result<RestoreResult, String> {
            let (draft_title, draft_content_json, draft_schema_version, draft_hash): (String, String, i64, String) = tx
                .query_row(
                    "SELECT title, content_json, content_schema_version, content_hash FROM page_recovery_drafts WHERE page_id = ?1",
                    params![page_id],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .optional()
                .map_err(|_| "database_query_failure".to_string())?
                .ok_or_else(|| "recovery_not_found".to_string())?;
            let current =
                fetch_current_state(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            let before_hash = compute_version_hash(
                &current.title,
                &current.content_json,
                current.content_schema_version,
            );
            let before_restore_id = insert_version(
                &tx,
                NewVersion {
                    page_id,
                    title: &current.title,
                    content_json: &current.content_json,
                    content_schema_version: current.content_schema_version,
                    content_hash: &before_hash,
                    source: "before_restore",
                    label: None,
                    created_by_action: Some("restore_recovery_draft"),
                },
            )?;
            let now = now_iso();
            tx.execute(
                "UPDATE pages SET title = ?1, updated_at = ?2 WHERE id = ?3",
                params![draft_title, now, page_id],
            )
            .unwrap();
            tx.execute(
                "UPDATE page_contents SET content_json = ?1, schema_version = ?2, updated_at = ?3 WHERE page_id = ?4",
                params![draft_content_json, draft_schema_version, now, page_id],
            ).unwrap();
            let recovered_id = insert_version(
                &tx,
                NewVersion {
                    page_id,
                    title: &draft_title,
                    content_json: &draft_content_json,
                    content_schema_version: draft_schema_version,
                    content_hash: &draft_hash,
                    source: "recovered",
                    label: None,
                    created_by_action: Some("restore_recovery_draft"),
                },
            )?;
            tx.execute(
                "DELETE FROM page_recovery_drafts WHERE page_id = ?1",
                params![page_id],
            )
            .unwrap();
            let page = fetch_page(&tx, page_id)?.ok_or_else(|| "page_not_found".to_string())?;
            Ok(RestoreResult {
                page,
                content_json: draft_content_json,
                content_schema_version: draft_schema_version,
                restored_version_id: recovered_id,
                before_restore_version_id: before_restore_id,
            })
        })();
        match result {
            Ok(r) => {
                tx.commit().unwrap();
                Ok(r)
            }
            Err(e) => {
                let _ = tx.rollback();
                Err(e)
            }
        }
    }

    #[test]
    fn restoring_a_recovery_draft_promotes_it_to_canonical_and_deletes_the_draft() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        conn.execute(
            "INSERT INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
             VALUES (?1, 'Recovered Title', '[\"recovered-content\"]', 1, ?2, 'session-1', ?3, NULL)",
            params![page.id, "d".repeat(64), now_iso()],
        )
        .unwrap();

        let result = restore_draft(&mut conn, &page.id).unwrap();
        assert_eq!(result.content_json, "[\"recovered-content\"]");
        assert_eq!(result.page.title, "Recovered Title");

        let draft_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_recovery_drafts WHERE page_id = ?1",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(draft_count, 0);

        let recovered_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM page_versions WHERE page_id = ?1 AND source = 'recovered'",
                params![page.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(recovered_count, 1);
    }

    #[test]
    fn restoring_a_missing_recovery_draft_fails_cleanly() {
        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        let err = restore_draft(&mut conn, &page.id).unwrap_err();
        assert_eq!(err, "recovery_not_found");
    }

    #[test]
    fn concurrent_versioned_saves_never_corrupt_state_and_pass_integrity_check() {
        use std::sync::Arc;
        use std::thread;

        let db = TempDb::new();
        let mut conn = db.connect();
        let page = create(&mut conn, None, "Page").unwrap();
        let page_id = page.id.clone();
        let shared = Arc::new(Mutex::new(conn));
        let thread_count = 8;

        let handles: Vec<_> = (0..thread_count)
            .map(|i| {
                let shared = Arc::clone(&shared);
                let page_id = page_id.clone();
                thread::spawn(move || {
                    let mut conn = shared.lock().unwrap();
                    save_versioned(
                        &mut conn,
                        &page_id,
                        &format!("[\"{i}\"]"),
                        1,
                        &format!("session-{i}"),
                    )
                    .unwrap();
                })
            })
            .collect();
        for handle in handles {
            handle.join().unwrap();
        }

        let conn = shared.lock().unwrap();
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        let fk_violations: i64 = conn
            .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(fk_violations, 0);
    }
}
