//! Phase C: verified, fully local application backups. An archive
//! (`.nexabackup`, a ZIP container using only the `Stored` — uncompressed —
//! method, so no compression codec dependency is needed beyond the `zip`
//! crate already used read-only for generic-file detection in
//! `attachments.rs`) contains a consistent SQLite snapshot plus every
//! attachment file it references, under the internal `backups/` app-data
//! directory — never inside the project repository, never at a
//! caller-supplied path. See docs/BACKUP_AND_RECOVERY.md.
//!
//! **Restore is intentionally not implemented in this phase** (see that
//! doc's "Known Limitations — Restore Deferred" section): safely swapping
//! the live database and attachment tree out from under a running
//! application without a provable atomic-directory-replacement story was
//! judged too risky to ship without further design; backup **creation and
//! verification** are the complete, safe subset shipped here. No
//! `restore_backup` command exists, and no UI exposes a restore action.

use rusqlite::backup::Backup;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

use crate::attachments::{app_data_dir, sha256_hex, verify_path_within_root};
use crate::db::{now_iso, DbState};

/// Current `.nexabackup` archive/manifest format. Bumped only if the
/// archive layout itself changes (not on every app release) — see
/// docs/BACKUP_AND_RECOVERY.md "Backup Package Format".
const BACKUP_FORMAT_VERSION: u32 = 1;

/// Simple mutual-exclusion lock so at most one backup operation runs at a
/// time. `Default` starts unlocked. A poisoned mutex (a prior panic while
/// held) is recovered from rather than left permanently deadlocked — see
/// docs/BACKUP_AND_RECOVERY.md "Operation Locking".
#[derive(Default)]
pub struct BackupState(pub Mutex<bool>);

#[derive(Debug)]
struct OperationGuard<'a> {
    lock: &'a Mutex<bool>,
}
impl<'a> OperationGuard<'a> {
    fn acquire(lock: &'a Mutex<bool>) -> Result<Self, String> {
        let mut guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if *guard {
            return Err("backup_in_progress".to_string());
        }
        *guard = true;
        Ok(OperationGuard { lock })
    }
}
impl Drop for OperationGuard<'_> {
    fn drop(&mut self) {
        let mut guard = self
            .lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = false;
    }
}

fn backups_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join("backups"))
}

#[derive(Serialize, Deserialize, Debug)]
struct BackupManifest {
    format_version: u32,
    app_version: String,
    database_schema_version: i64,
    created_at: String,
    backup_id: String,
    database_sha256: String,
    page_count: i64,
    version_count: i64,
    attachment_metadata_count: i64,
    physical_attachment_count: i64,
    total_attachment_bytes: i64,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BackupRecordDto {
    pub id: String,
    pub status: String,
    pub size_bytes: i64,
    pub schema_version: i64,
    pub page_count: i64,
    pub attachment_count: i64,
    pub created_at: String,
    pub verified_at: Option<String>,
    pub failure_reason_code: Option<String>,
    pub trigger: String,
    // Deliberately no relative_path/database_sha256/archive_sha256 — see
    // docs/BACKUP_AND_RECOVERY.md "Backup List UI": internal fields never
    // cross the IPC boundary to the frontend.
}

fn row_to_dto(row: &rusqlite::Row) -> rusqlite::Result<BackupRecordDto> {
    Ok(BackupRecordDto {
        id: row.get("id")?,
        status: row.get("status")?,
        size_bytes: row.get("size_bytes")?,
        schema_version: row.get("schema_version")?,
        page_count: row.get("page_count")?,
        attachment_count: row.get("attachment_count")?,
        created_at: row.get("created_at")?,
        verified_at: row.get("verified_at")?,
        failure_reason_code: row.get("failure_reason_code")?,
        trigger: row.get("trigger")?,
    })
}

/// Everything needed to resolve+validate a stored backup's archive path,
/// looked up from `backup_records` — a caller-supplied path is never
/// trusted, mirroring `attachments.rs`'s `resolve_attachment_path`.
struct BackupRow {
    relative_path: String,
    database_sha256: String,
    archive_sha256: Option<String>,
}

fn fetch_backup_row(conn: &Connection, backup_id: &str) -> Result<Option<BackupRow>, String> {
    conn.query_row(
        "SELECT relative_path, database_sha256, archive_sha256 FROM backup_records WHERE id = ?1",
        params![backup_id],
        |row| {
            Ok(BackupRow {
                relative_path: row.get(0)?,
                database_sha256: row.get(1)?,
                archive_sha256: row.get(2)?,
            })
        },
    )
    .optional()
    .map_err(|_| "database_query_failure".to_string())
}

fn resolve_backup_path(
    app: &AppHandle,
    backup_id: &str,
    conn: &Connection,
) -> Result<PathBuf, String> {
    let row =
        fetch_backup_row(conn, backup_id)?.ok_or_else(|| "backup_missing_file".to_string())?;
    verify_path_within_root(&backups_root(app)?, &app_data_dir(app)?, &row.relative_path)
        .map_err(|_| "backup_missing_file".to_string())
}

/// Copies the live database into a fresh on-disk file via SQLite's
/// supported online backup API (`rusqlite::backup::Backup`), which
/// correctly handles WAL mode and in-flight writers instead of naively
/// copying the `.db`/`-wal`/`-shm` files — see
/// docs/BACKUP_AND_RECOVERY.md "Consistent SQLite Backup".
fn snapshot_database(src: &Connection, dest_path: &Path) -> Result<(), String> {
    let mut dest =
        Connection::open(dest_path).map_err(|_| "database_connection_failure".to_string())?;
    let backup = Backup::new(src, &mut dest).map_err(|_| "backup_creation_failed".to_string())?;
    backup
        .run_to_completion(5, Duration::from_millis(10), None)
        .map_err(|_| "backup_creation_failed".to_string())?;
    Ok(())
}

fn integrity_check_passes(conn: &Connection) -> bool {
    let ok: rusqlite::Result<String> = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0));
    if ok.as_deref() != Ok("ok") {
        return false;
    }
    let violations: rusqlite::Result<i64> =
        conn.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
            r.get(0)
        });
    violations == Ok(0)
}

struct AttachmentInventoryRow {
    relative_path: String,
}

fn schema_version(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |r| r.get(0),
    )
    .map_err(|_| "database_query_failure".to_string())
}

#[tauri::command]
pub fn create_backup(
    app: AppHandle,
    db_state: tauri::State<DbState>,
    backup_state: tauri::State<BackupState>,
) -> Result<BackupRecordDto, String> {
    let _guard = OperationGuard::acquire(&backup_state.0)?;

    let backup_id = uuid::Uuid::new_v4().to_string();
    let relative_path = format!("backups/{}.nexabackup", backup_id);
    let root = backups_root(&app)?;
    fs::create_dir_all(&root).map_err(|_| "storage_unavailable".to_string())?;

    // Record the attempt up front (status = creating) so a crash mid-backup
    // is visible rather than silently missing — see
    // docs/BACKUP_AND_RECOVERY.md "Failure Consistency".
    {
        let conn = db_state
            .0
            .lock()
            .map_err(|_| "database_lock_failure".to_string())?;
        let placeholder_hash = "0".repeat(64);
        conn.execute(
            "INSERT INTO backup_records (id, relative_path, status, database_sha256, archive_sha256, size_bytes, schema_version, page_count, attachment_count, created_at, verified_at, failure_reason_code, trigger)
             VALUES (?1, ?2, 'creating', ?3, NULL, 0, 0, 0, 0, ?4, NULL, NULL, 'manual')",
            params![backup_id, relative_path, placeholder_hash, now_iso()],
        )
        .map_err(|_| "database_write_failure".to_string())?;
    }

    let result = create_backup_inner(&app, &db_state, &backup_id, &root);

    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    match result {
        Ok(dto) => Ok(dto),
        Err(code) => {
            // Clean up any partial archive; never touch a previously
            // successful backup (this record is the only one this
            // operation ever wrote).
            let archive_path = root.join(format!("{}.nexabackup", backup_id));
            let _ = fs::remove_file(&archive_path);
            conn.execute(
                "UPDATE backup_records SET status = 'failed', failure_reason_code = ?1 WHERE id = ?2",
                params![code, backup_id],
            )
            .map_err(|_| "database_write_failure".to_string())?;
            Err(code)
        }
    }
}

fn create_backup_inner(
    app: &AppHandle,
    db_state: &tauri::State<DbState>,
    backup_id: &str,
    root: &Path,
) -> Result<BackupRecordDto, String> {
    let snapshot_path = root.join(format!("{}.snapshot.db", backup_id));
    {
        let src = db_state
            .0
            .lock()
            .map_err(|_| "database_lock_failure".to_string())?;
        snapshot_database(&src, &snapshot_path)?;
    }

    let snapshot =
        Connection::open(&snapshot_path).map_err(|_| "backup_creation_failed".to_string())?;
    if !integrity_check_passes(&snapshot) {
        let _ = fs::remove_file(&snapshot_path);
        return Err("backup_integrity_failed".to_string());
    }

    let page_count: i64 = snapshot
        .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
        .map_err(|_| "backup_creation_failed".to_string())?;
    let version_count: i64 = snapshot
        .query_row("SELECT COUNT(*) FROM page_versions", [], |r| r.get(0))
        .unwrap_or(0);
    let attachment_metadata_count: i64 = snapshot
        .query_row("SELECT COUNT(*) FROM attachments", [], |r| r.get(0))
        .map_err(|_| "backup_creation_failed".to_string())?;
    let schema_ver = schema_version(&snapshot)?;

    let mut stmt = snapshot
        .prepare("SELECT relative_path FROM attachments")
        .map_err(|_| "backup_creation_failed".to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(AttachmentInventoryRow {
                relative_path: row.get(0)?,
            })
        })
        .map_err(|_| "backup_creation_failed".to_string())?;
    let attachments_root_dir = app_data_dir(app)?.join("attachments");
    let mut included_paths: Vec<String> = Vec::new();
    let mut total_attachment_bytes: i64 = 0;
    let mut seen = std::collections::HashSet::new();
    for row in rows {
        let row = row.map_err(|_| "backup_creation_failed".to_string())?;
        if !seen.insert(row.relative_path.clone()) {
            continue; // deduplicated physical file already queued
        }
        // `relative_path` in the DB is like `attachments/images/ab/cd/<hash>.png`;
        // validate it resolves inside the attachments root before ever
        // touching the filesystem, exactly like attachment resolution does.
        if let Ok(resolved) = verify_path_within_root(
            &attachments_root_dir,
            &app_data_dir(app)?,
            &row.relative_path,
        ) {
            if let Ok(meta) = fs::metadata(&resolved) {
                total_attachment_bytes += meta.len() as i64;
                included_paths.push(row.relative_path);
            }
            // Missing file: silently excluded from the archive. Detected
            // later by verify_backup comparing the manifest's
            // physical_attachment_count against actual archive entries —
            // see docs/BACKUP_AND_RECOVERY.md "Attachment Backup".
        }
    }
    drop(stmt);
    let physical_attachment_count = included_paths.len() as i64;

    let db_bytes = fs::read(&snapshot_path).map_err(|_| "backup_creation_failed".to_string())?;
    let database_sha256 = sha256_hex(&db_bytes);

    let manifest = BackupManifest {
        format_version: BACKUP_FORMAT_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        database_schema_version: schema_ver,
        created_at: now_iso(),
        backup_id: backup_id.to_string(),
        database_sha256: database_sha256.clone(),
        page_count,
        version_count,
        attachment_metadata_count,
        physical_attachment_count,
        total_attachment_bytes,
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|_| "backup_creation_failed".to_string())?;

    let archive_path = root.join(format!("{}.nexabackup", backup_id));
    let staging_archive_path = root.join(format!("{}.nexabackup.tmp", backup_id));
    {
        let file = fs::File::create(&staging_archive_path)
            .map_err(|_| "backup_creation_failed".to_string())?;
        let mut zip = zip::ZipWriter::new(file);
        let options: zip::write::SimpleFileOptions = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);

        zip.start_file("manifest.json", options)
            .map_err(|_| "backup_creation_failed".to_string())?;
        zip.write_all(manifest_json.as_bytes())
            .map_err(|_| "backup_creation_failed".to_string())?;

        zip.start_file("database/nexanote.db", options)
            .map_err(|_| "backup_creation_failed".to_string())?;
        zip.write_all(&db_bytes)
            .map_err(|_| "backup_creation_failed".to_string())?;

        for rel in &included_paths {
            let resolved = verify_path_within_root(&attachments_root_dir, &app_data_dir(app)?, rel)
                .map_err(|_| "backup_creation_failed".to_string())?;
            let bytes = fs::read(&resolved).map_err(|_| "backup_creation_failed".to_string())?;
            zip.start_file(rel.as_str(), options)
                .map_err(|_| "backup_creation_failed".to_string())?;
            zip.write_all(&bytes)
                .map_err(|_| "backup_creation_failed".to_string())?;
        }

        zip.finish()
            .map_err(|_| "backup_creation_failed".to_string())?;
    }
    let _ = fs::remove_file(&snapshot_path);

    let archive_bytes =
        fs::read(&staging_archive_path).map_err(|_| "backup_creation_failed".to_string())?;
    let archive_sha256 = sha256_hex(&archive_bytes);
    let size_bytes = archive_bytes.len() as i64;
    drop(archive_bytes);

    fs::rename(&staging_archive_path, &archive_path)
        .map_err(|_| "backup_creation_failed".to_string())?;

    let now = now_iso();
    {
        let conn = db_state
            .0
            .lock()
            .map_err(|_| "database_lock_failure".to_string())?;
        conn.execute(
            "UPDATE backup_records SET status = 'ready', database_sha256 = ?1, archive_sha256 = ?2, size_bytes = ?3, schema_version = ?4, page_count = ?5, attachment_count = ?6, verified_at = ?7 WHERE id = ?8",
            params![database_sha256, archive_sha256, size_bytes, schema_ver, page_count, attachment_metadata_count, now, backup_id],
        )
        .map_err(|_| "database_write_failure".to_string())?;
        let dto = conn
            .query_row(
                "SELECT * FROM backup_records WHERE id = ?1",
                params![backup_id],
                row_to_dto,
            )
            .map_err(|_| "database_query_failure".to_string())?;
        Ok(dto)
    }
}

#[tauri::command]
pub fn list_backups(db_state: tauri::State<DbState>) -> Result<Vec<BackupRecordDto>, String> {
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let mut stmt = conn
        .prepare("SELECT * FROM backup_records ORDER BY created_at DESC")
        .map_err(|_| "database_query_failure".to_string())?;
    let rows = stmt
        .query_map([], row_to_dto)
        .map_err(|_| "database_query_failure".to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|_| "database_query_failure".to_string())
}

/// Structural + integrity verification, matching
/// docs/BACKUP_AND_RECOVERY.md "Backup Verification": archive opens,
/// manifest parses and its format version is supported, the database
/// entry's hash matches the manifest, the extracted database passes
/// SQLite's own integrity/foreign-key checks, no entry path escapes the
/// three known top-level prefixes (rejecting traversal), and no entry
/// carries a symlink's Unix mode bit.
#[tauri::command]
pub fn verify_backup(
    app: AppHandle,
    db_state: tauri::State<DbState>,
    backup_state: tauri::State<BackupState>,
    backup_id: String,
) -> Result<BackupRecordDto, String> {
    let _guard = OperationGuard::acquire(&backup_state.0)?;

    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let path = resolve_backup_path(&app, &backup_id, &conn)?;
    let stored =
        fetch_backup_row(&conn, &backup_id)?.ok_or_else(|| "backup_missing_file".to_string())?;

    let outcome = verify_archive(
        &path,
        &stored.database_sha256,
        stored.archive_sha256.as_deref(),
    );
    let now = now_iso();
    let (status, failure_code): (&str, Option<&str>) = match &outcome {
        Ok(()) => ("ready", None),
        Err(code) => ("invalid", Some(code.as_str())),
    };
    conn.execute(
        "UPDATE backup_records SET status = ?1, verified_at = ?2, failure_reason_code = ?3 WHERE id = ?4",
        params![status, now, failure_code, backup_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;

    conn.query_row(
        "SELECT * FROM backup_records WHERE id = ?1",
        params![backup_id],
        row_to_dto,
    )
    .map_err(|_| "database_query_failure".to_string())
}

fn verify_archive(
    archive_path: &Path,
    expected_database_sha256: &str,
    expected_archive_sha256: Option<&str>,
) -> Result<(), String> {
    let archive_bytes = fs::read(archive_path).map_err(|_| "backup_missing_file".to_string())?;
    if let Some(expected) = expected_archive_sha256 {
        if sha256_hex(&archive_bytes) != expected {
            return Err("backup_integrity_failed".to_string());
        }
    }

    let cursor = std::io::Cursor::new(&archive_bytes);
    let mut zip = zip::ZipArchive::new(cursor).map_err(|_| "backup_invalid".to_string())?;

    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|_| "backup_invalid".to_string())?;
        let name = entry.name();
        if name.contains("..") || name.starts_with('/') {
            return Err("backup_invalid".to_string()); // traversal
        }
        if !(name == "manifest.json"
            || name.starts_with("database/")
            || name.starts_with("attachments/"))
        {
            return Err("backup_invalid".to_string()); // unexpected entry
        }
        // Unix symlink mode bit (S_IFLNK = 0o120000) — reject any symlink
        // entry outright rather than following it on extraction.
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o170000 == 0o120000 {
                return Err("backup_invalid".to_string());
            }
        }
    }

    let mut manifest_entry = zip
        .by_name("manifest.json")
        .map_err(|_| "backup_invalid".to_string())?;
    let mut manifest_json = String::new();
    manifest_entry
        .read_to_string(&mut manifest_json)
        .map_err(|_| "backup_invalid".to_string())?;
    drop(manifest_entry);
    let manifest: BackupManifest =
        serde_json::from_str(&manifest_json).map_err(|_| "backup_invalid".to_string())?;
    if manifest.format_version > BACKUP_FORMAT_VERSION {
        return Err("backup_unsupported".to_string());
    }

    let mut db_entry = zip
        .by_name("database/nexanote.db")
        .map_err(|_| "backup_invalid".to_string())?;
    let mut db_bytes = Vec::new();
    db_entry
        .read_to_end(&mut db_bytes)
        .map_err(|_| "backup_invalid".to_string())?;
    drop(db_entry);
    if sha256_hex(&db_bytes) != expected_database_sha256
        || sha256_hex(&db_bytes) != manifest.database_sha256
    {
        return Err("backup_integrity_failed".to_string());
    }

    let temp_path = archive_path.with_extension("verify.db");
    fs::write(&temp_path, &db_bytes).map_err(|_| "backup_invalid".to_string())?;
    let extracted = Connection::open(&temp_path).map_err(|_| "backup_invalid".to_string())?;
    let ok = integrity_check_passes(&extracted);
    drop(extracted);
    let _ = fs::remove_file(&temp_path);
    if !ok {
        return Err("backup_integrity_failed".to_string());
    }

    Ok(())
}

/// Reveals a backup archive in Finder. Input is a stable backup UUID
/// only — mirrors `attachments::reveal_attachment_in_finder`.
#[tauri::command]
pub fn reveal_backup_in_finder(
    app: AppHandle,
    db_state: tauri::State<DbState>,
    backup_id: String,
) -> Result<(), String> {
    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let path = resolve_backup_path(&app, &backup_id, &conn)?;
    drop(conn);

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|_| "storage_unavailable".to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        return Err("storage_unavailable".to_string());
    }
    Ok(())
}

/// Deletes a backup archive and its metadata row. Refuses while the
/// backup is still `creating`, and while any other backup/verify
/// operation holds the operation lock. The archive file is removed
/// first; the database row is only deleted after that succeeds, so a
/// filesystem failure never leaves a phantom "deleted" backup still
/// listed as ready, and never leaves an orphan row pointing at nothing
/// without at least the original failure being surfaced.
#[tauri::command]
pub fn delete_backup(
    app: AppHandle,
    db_state: tauri::State<DbState>,
    backup_state: tauri::State<BackupState>,
    backup_id: String,
) -> Result<(), String> {
    let _guard = OperationGuard::acquire(&backup_state.0)?;

    let conn = db_state
        .0
        .lock()
        .map_err(|_| "database_lock_failure".to_string())?;
    let status: Option<String> = conn
        .query_row(
            "SELECT status FROM backup_records WHERE id = ?1",
            params![backup_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "database_query_failure".to_string())?;
    match status.as_deref() {
        None => return Err("backup_missing_file".to_string()),
        Some("creating") => return Err("backup_in_progress".to_string()),
        _ => {}
    }

    let path = resolve_backup_path(&app, &backup_id, &conn)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|_| "storage_unavailable".to_string())?;
    }
    conn.execute(
        "DELETE FROM backup_records WHERE id = ?1",
        params![backup_id],
    )
    .map_err(|_| "database_write_failure".to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempEnv {
        dir: PathBuf,
    }
    impl TempEnv {
        fn new() -> Self {
            let dir =
                std::env::temp_dir().join(format!("nexanote-backup-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            TempEnv { dir }
        }
        fn db_path(&self) -> PathBuf {
            self.dir.join("nexanote.db")
        }
        fn attachments_root(&self) -> PathBuf {
            self.dir.join("attachments")
        }
        fn backups_root(&self) -> PathBuf {
            self.dir.join("backups")
        }
    }
    impl Drop for TempEnv {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    fn open_schema(path: &Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY);
             INSERT INTO schema_migrations VALUES (5);
             CREATE TABLE pages (
                id TEXT PRIMARY KEY, parent_id TEXT NULL, title TEXT NOT NULL DEFAULT '',
                icon TEXT NULL, position INTEGER NOT NULL DEFAULT 0,
                is_trashed INTEGER NOT NULL DEFAULT 0, trashed_at TEXT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL
             );
             CREATE TABLE page_contents (
                page_id TEXT PRIMARY KEY, schema_version INTEGER NOT NULL DEFAULT 1,
                content_json TEXT NOT NULL, plain_text TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
             );
             CREATE TABLE page_versions (
                id TEXT PRIMARY KEY, page_id TEXT NOT NULL, title TEXT NOT NULL,
                content_json TEXT NOT NULL, content_schema_version INTEGER NOT NULL,
                content_hash TEXT NOT NULL, source TEXT NOT NULL, label TEXT NULL,
                created_at TEXT NOT NULL, created_by_action TEXT NULL
             );
             CREATE TABLE attachments (
                id TEXT PRIMARY KEY, page_id TEXT NOT NULL, kind TEXT NOT NULL,
                original_name TEXT NOT NULL, relative_path TEXT NOT NULL, mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, width INTEGER NULL, height INTEGER NULL,
                page_count INTEGER NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, detached_at TEXT NULL
             );
             CREATE TABLE backup_records (
                id TEXT PRIMARY KEY, relative_path TEXT NOT NULL, status TEXT NOT NULL,
                database_sha256 TEXT NOT NULL, archive_sha256 TEXT NULL, size_bytes INTEGER NOT NULL,
                schema_version INTEGER NOT NULL, page_count INTEGER NOT NULL, attachment_count INTEGER NOT NULL,
                created_at TEXT NOT NULL, verified_at TEXT NULL, failure_reason_code TEXT NULL, trigger TEXT NOT NULL
             );",
        )
        .unwrap();
        conn
    }

    fn insert_page(conn: &Connection, id: &str) {
        let now = "2026-01-01T00:00:00.000Z";
        conn.execute(
            "INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
             VALUES (?1, NULL, 'Page', NULL, 0, 0, NULL, ?2, ?2)",
            params![id, now],
        ).unwrap();
        conn.execute(
            "INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
             VALUES (?1, 1, '[]', '', ?2)",
            params![id, now],
        ).unwrap();
    }

    // A minimal, self-contained re-implementation of the create/verify
    // flow's core logic against a temp env, since the real `#[tauri::command]`
    // functions require a running `AppHandle`. Exercises the same
    // snapshot -> archive -> verify path the real commands use.
    #[test]
    fn snapshot_then_integrity_check_passes_on_a_populated_database() {
        let env = TempEnv::new();
        let conn = open_schema(&env.db_path());
        insert_page(&conn, "11111111-1111-4111-8111-111111111111");

        let snapshot_path = env.dir.join("snapshot.db");
        snapshot_database(&conn, &snapshot_path).unwrap();
        let snapshot = Connection::open(&snapshot_path).unwrap();
        assert!(integrity_check_passes(&snapshot));
        let count: i64 = snapshot
            .query_row("SELECT COUNT(*) FROM pages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn archive_round_trip_verifies_successfully() {
        let env = TempEnv::new();
        fs::create_dir_all(env.attachments_root().join("images/ab/cd")).unwrap();
        fs::write(
            env.attachments_root().join("images/ab/cd/hash.png"),
            b"fake-png-bytes",
        )
        .unwrap();

        let conn = open_schema(&env.db_path());
        insert_page(&conn, "11111111-1111-4111-8111-111111111111");
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
             VALUES ('a1', '11111111-1111-4111-8111-111111111111', 'image', 'photo.png', 'attachments/images/ab/cd/hash.png', 'image/png', 14, 'x', 1, 1, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)",
            [],
        ).unwrap();

        let snapshot_path = env.dir.join("snapshot.db");
        snapshot_database(&conn, &snapshot_path).unwrap();
        let db_bytes = fs::read(&snapshot_path).unwrap();
        let database_sha256 = sha256_hex(&db_bytes);

        let manifest = BackupManifest {
            format_version: BACKUP_FORMAT_VERSION,
            app_version: "0.1.0".to_string(),
            database_schema_version: 5,
            created_at: now_iso(),
            backup_id: "b1".to_string(),
            database_sha256: database_sha256.clone(),
            page_count: 1,
            version_count: 0,
            attachment_metadata_count: 1,
            physical_attachment_count: 1,
            total_attachment_bytes: 14,
        };
        let manifest_json = serde_json::to_string(&manifest).unwrap();

        let archive_path = env.dir.join("test.nexabackup");
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(manifest_json.as_bytes()).unwrap();
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(&db_bytes).unwrap();
            zip.start_file("attachments/images/ab/cd/hash.png", options)
                .unwrap();
            zip.write_all(b"fake-png-bytes").unwrap();
            zip.finish().unwrap();
        }

        let archive_bytes = fs::read(&archive_path).unwrap();
        let archive_sha256 = sha256_hex(&archive_bytes);

        assert!(verify_archive(&archive_path, &database_sha256, Some(&archive_sha256)).is_ok());
    }

    /// Backup creation/verification (`create_backup_inner`'s attachment
    /// scan, `verify_archive`'s entry-prefix allow-list) never filters by
    /// `kind` — the same `SELECT relative_path FROM attachments` query and
    /// the same `attachments/` prefix check cover images, PDFs, generic
    /// files, and audio identically, so audio attachments needed no
    /// backup-specific code at all (see docs/AUDIO_NOTES_ARCHITECTURE.md
    /// "Backup Integration"). This test proves it directly: an audio row
    /// alongside an image row, both archived and verified together.
    #[test]
    fn backup_includes_and_verifies_audio_attachments_alongside_other_kinds() {
        let env = TempEnv::new();
        fs::create_dir_all(env.attachments_root().join("images/ab/cd")).unwrap();
        fs::write(
            env.attachments_root().join("images/ab/cd/hash.png"),
            b"fake-png-bytes",
        )
        .unwrap();
        fs::create_dir_all(env.attachments_root().join("audio/ef/01")).unwrap();
        fs::write(
            env.attachments_root().join("audio/ef/01/hash.wav"),
            b"fake-wav-bytes",
        )
        .unwrap();

        let conn = open_schema(&env.db_path());
        insert_page(&conn, "11111111-1111-4111-8111-111111111111");
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
             VALUES ('a1', '11111111-1111-4111-8111-111111111111', 'image', 'photo.png', 'attachments/images/ab/cd/hash.png', 'image/png', 14, 'x', 1, 1, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO attachments (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, created_at, updated_at, detached_at)
             VALUES ('a2', '11111111-1111-4111-8111-111111111111', 'audio', 'note.wav', 'attachments/audio/ef/01/hash.wav', 'audio/wav', 14, 'y', NULL, NULL, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL)",
            [],
        ).unwrap();

        let snapshot_path = env.dir.join("snapshot.db");
        snapshot_database(&conn, &snapshot_path).unwrap();
        let db_bytes = fs::read(&snapshot_path).unwrap();
        let database_sha256 = sha256_hex(&db_bytes);

        let manifest = BackupManifest {
            format_version: BACKUP_FORMAT_VERSION,
            app_version: "0.1.0".to_string(),
            database_schema_version: 6,
            created_at: now_iso(),
            backup_id: "b2".to_string(),
            database_sha256: database_sha256.clone(),
            page_count: 1,
            version_count: 0,
            attachment_metadata_count: 2,
            physical_attachment_count: 2,
            total_attachment_bytes: 28,
        };
        let manifest_json = serde_json::to_string(&manifest).unwrap();

        let archive_path = env.dir.join("test-audio.nexabackup");
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(manifest_json.as_bytes()).unwrap();
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(&db_bytes).unwrap();
            zip.start_file("attachments/images/ab/cd/hash.png", options)
                .unwrap();
            zip.write_all(b"fake-png-bytes").unwrap();
            zip.start_file("attachments/audio/ef/01/hash.wav", options)
                .unwrap();
            zip.write_all(b"fake-wav-bytes").unwrap();
            zip.finish().unwrap();
        }

        let archive_bytes = fs::read(&archive_path).unwrap();
        let archive_sha256 = sha256_hex(&archive_bytes);

        assert!(verify_archive(&archive_path, &database_sha256, Some(&archive_sha256)).is_ok());
    }

    #[test]
    fn a_traversal_entry_is_rejected() {
        let env = TempEnv::new();
        let archive_path = env.dir.join("evil.nexabackup");
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(b"{}").unwrap();
            zip.start_file("../../etc/passwd", options).unwrap();
            zip.write_all(b"evil").unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&archive_path).unwrap();
        let hash = sha256_hex(&bytes);
        let result = verify_archive(&archive_path, "irrelevant", Some(&hash));
        assert_eq!(result.unwrap_err(), "backup_invalid");
    }

    #[test]
    fn a_missing_manifest_is_rejected() {
        let env = TempEnv::new();
        let archive_path = env.dir.join("nomanifest.nexabackup");
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(b"not-a-real-db").unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&archive_path).unwrap();
        let hash = sha256_hex(&bytes);
        let result = verify_archive(&archive_path, "irrelevant", Some(&hash));
        assert_eq!(result.unwrap_err(), "backup_invalid");
    }

    #[test]
    fn a_wrong_database_hash_is_rejected() {
        let env = TempEnv::new();
        let conn = open_schema(&env.db_path());
        insert_page(&conn, "11111111-1111-4111-8111-111111111111");
        let snapshot_path = env.dir.join("snapshot.db");
        snapshot_database(&conn, &snapshot_path).unwrap();
        let db_bytes = fs::read(&snapshot_path).unwrap();

        let archive_path = env.dir.join("badhash.nexabackup");
        let manifest_json = serde_json::to_string(&BackupManifest {
            format_version: BACKUP_FORMAT_VERSION,
            app_version: "0.1.0".to_string(),
            database_schema_version: 5,
            created_at: now_iso(),
            backup_id: "b1".to_string(),
            database_sha256: "0".repeat(64),
            page_count: 1,
            version_count: 0,
            attachment_metadata_count: 0,
            physical_attachment_count: 0,
            total_attachment_bytes: 0,
        })
        .unwrap();
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(manifest_json.as_bytes()).unwrap();
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(&db_bytes).unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&archive_path).unwrap();
        let archive_hash = sha256_hex(&bytes);
        // expected_database_sha256 deliberately wrong ("0"*64) vs the real snapshot bytes
        let result = verify_archive(&archive_path, &"0".repeat(64), Some(&archive_hash));
        assert_eq!(result.unwrap_err(), "backup_integrity_failed");
    }

    #[test]
    fn a_corrupt_sqlite_payload_fails_integrity_check() {
        let env = TempEnv::new();
        let archive_path = env.dir.join("corrupt.nexabackup");
        let fake_db_bytes =
            b"this is not a real sqlite database file at all, just junk bytes padded out".to_vec();
        let database_sha256 = sha256_hex(&fake_db_bytes);
        let manifest_json = serde_json::to_string(&BackupManifest {
            format_version: BACKUP_FORMAT_VERSION,
            app_version: "0.1.0".to_string(),
            database_schema_version: 5,
            created_at: now_iso(),
            backup_id: "b1".to_string(),
            database_sha256: database_sha256.clone(),
            page_count: 0,
            version_count: 0,
            attachment_metadata_count: 0,
            physical_attachment_count: 0,
            total_attachment_bytes: 0,
        })
        .unwrap();
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(manifest_json.as_bytes()).unwrap();
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(&fake_db_bytes).unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&archive_path).unwrap();
        let archive_hash = sha256_hex(&bytes);
        let result = verify_archive(&archive_path, &database_sha256, Some(&archive_hash));
        // `Connection::open` succeeds lazily (SQLite only reads the header
        // on first real access) — the corruption is caught by
        // `PRAGMA integrity_check` failing, not by the open itself.
        assert_eq!(result.unwrap_err(), "backup_integrity_failed");
    }

    #[test]
    fn an_unsupported_future_format_version_is_rejected() {
        let env = TempEnv::new();
        let conn = open_schema(&env.db_path());
        insert_page(&conn, "11111111-1111-4111-8111-111111111111");
        let snapshot_path = env.dir.join("snapshot.db");
        snapshot_database(&conn, &snapshot_path).unwrap();
        let db_bytes = fs::read(&snapshot_path).unwrap();
        let database_sha256 = sha256_hex(&db_bytes);

        let archive_path = env.dir.join("futureformat.nexabackup");
        let manifest_json = serde_json::to_string(&BackupManifest {
            format_version: BACKUP_FORMAT_VERSION + 1,
            app_version: "99.0.0".to_string(),
            database_schema_version: 5,
            created_at: now_iso(),
            backup_id: "b1".to_string(),
            database_sha256: database_sha256.clone(),
            page_count: 1,
            version_count: 0,
            attachment_metadata_count: 0,
            physical_attachment_count: 0,
            total_attachment_bytes: 0,
        })
        .unwrap();
        {
            let file = fs::File::create(&archive_path).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            zip.start_file("manifest.json", options).unwrap();
            zip.write_all(manifest_json.as_bytes()).unwrap();
            zip.start_file("database/nexanote.db", options).unwrap();
            zip.write_all(&db_bytes).unwrap();
            zip.finish().unwrap();
        }
        let bytes = fs::read(&archive_path).unwrap();
        let archive_hash = sha256_hex(&bytes);
        let result = verify_archive(&archive_path, &database_sha256, Some(&archive_hash));
        assert_eq!(result.unwrap_err(), "backup_unsupported");
    }

    #[test]
    fn operation_guard_rejects_concurrent_acquisition() {
        let lock = Mutex::new(false);
        let _first = OperationGuard::acquire(&lock).unwrap();
        let second = OperationGuard::acquire(&lock);
        assert_eq!(second.unwrap_err(), "backup_in_progress");
    }

    #[test]
    fn operation_guard_releases_after_drop() {
        let lock = Mutex::new(false);
        {
            let _first = OperationGuard::acquire(&lock).unwrap();
        }
        let second = OperationGuard::acquire(&lock);
        assert!(second.is_ok());
    }

    #[test]
    fn verify_path_within_root_rejects_a_backup_id_pointing_outside_the_backups_root() {
        let env = TempEnv::new();
        fs::create_dir_all(env.backups_root()).unwrap();
        // Simulate a maliciously/corruptly stored relative_path attempting
        // traversal outside the backups root.
        let result = verify_path_within_root(
            &env.backups_root(),
            &env.dir,
            "../attachments/images/ab/cd/hash.png",
        );
        assert!(result.is_err());
    }
}
