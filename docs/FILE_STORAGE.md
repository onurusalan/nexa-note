# NexaNote — File Storage

## macOS Application Data Directory Strategy

NexaNote uses Tauri's standard per-app data directory, resolved via Tauri's
path APIs (`appDataDir`), not a hardcoded path. On macOS this resolves to:

```
~/Library/Application Support/com.onurusalan.nexanote/
```

This directory (and only this directory) is where NexaNote reads and writes
persistent data. Nothing is written outside it except OS-standard caches
Tauri itself may create (e.g. WebView cache), which are not user data.

## SQLite Database Location

```
~/Library/Application Support/com.onurusalan.nexanote/nexanote.db
```
(plus `nexanote.db-wal` and `nexanote.db-shm` while WAL mode is active).

The database path is resolved at runtime through the app data directory
API — never hardcoded as an absolute string in source.

## Attachment Directory Structure — **implemented Phase 2C1 (images), generalized Phase B (PDF/generic files)**

```
attachments/
├── images/
│   └── <hash[0:2]>/<hash[2:4]>/<sha256>.<png|jpg|gif|webp>
├── pdf/
│   └── <hash[0:2]>/<hash[2:4]>/<sha256>.pdf
├── files/
│   └── <hash[0:2]>/<hash[2:4]>/<sha256>.<txt|md|csv|json|zip|docx|xlsx|pptx>
└── staging/                      # random-named in-progress writes, shared by all three kinds
```

See [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Storage Structure" for
the Phase B additions (`pdf/`, `files/`) — the staging-then-finalize
write pattern, hash-sharding, and dedup logic described below are shared
by all three kinds via one Rust helper (`finalize_into`), not duplicated
per kind.

- **Superseded from the original Step 1 sketch above** (UUID-prefix
  sharding, no dedup): Phase 2C1 explicitly requires SHA-256-based
  deduplication, so the on-disk filename is derived from content hash,
  not the attachment's UUID — the UUID lives only in the `attachments.id`
  database column. Two-level hash-prefix sharding (2 hex chars each)
  still avoids unbounded flat directories, same rationale as the
  original sketch.
- Files are read into memory, validated (real content decode, not
  extension/MIME), and written — never symlinked, never referenced from
  their original location.
- Written to `staging/` first (a random UUID-named temp file), then
  `fs::rename`d into its final hash-sharded path — atomic on the same
  filesystem, so a crash mid-write can never leave a partially-written
  file at a path other code might treat as valid.
- If the final path already exists (identical bytes previously imported),
  the staging copy is discarded instead of overwriting — this is how
  deduplication actually happens on disk.
- `attachments.relative_path` in SQLite stores the path relative to the
  app data directory (e.g. `attachments/images/a3/f1/<sha256>.png`),
  never an absolute path — validated as non-absolute and traversal-free
  by the repository layer before insert.
- Full design detail, the import pipeline, and the stable
  `nexanote://attachment/<uuid>` reference stored in page content instead
  of any resolvable path: [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md).

## Thumbnail Directory

```
thumbnails/
└── <same sharding as attachments>/
    └── <attachment-uuid>.webp
```

Generated lazily for image/PDF-preview attachments; safe to delete and
regenerate entirely (not a source of truth).

## Backup Directory — **implemented Phase C (creation/verification only)**

```
backups/
└── <uuid>.nexabackup     (a ZIP archive, Stored/uncompressed — not a directory)
```

Each `.nexabackup` file is a self-contained snapshot: `manifest.json`, a
consistent SQLite snapshot (via `rusqlite`'s online backup API, not a naive
file copy — see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#consistent-sqlite-backup)),
and every attachment file the database snapshot references, hash-sharded
under `attachments/{images,pdf,files}/...` the same way the live attachment
tree is. `relative_path` is validated against this root with the same
`verify_path_within_root` check used for live attachment resolution before
any filesystem access — see
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) for the full format,
manifest fields, and verification checks. **A backup archive alone is not
currently sufficient to restore** — no restore code path exists yet (see
that document's "Known Limitations").

## Export Directory

```
exports/
└── <export-name>/
```

User-triggered exports (future feature, e.g. Markdown/HTML export of a page
tree) are staged here before the user is prompted to save them elsewhere via
a native save dialog. Not a durable storage location the app depends on.

## Temporary File Strategy

```
tmp/
```

Used for in-progress operations that must not corrupt real data if
interrupted (e.g. writing an import/export archive, staging an attachment
before its hash is verified). Files here are written, fsynced, and only then
moved (atomic rename) into their permanent location. `tmp/` is safe to purge
entirely on startup if leftover files are found from a crash.

## Relative Path Rules

- SQLite never stores an absolute filesystem path for user content.
- All attachment/thumbnail/export paths stored in the database are relative
  to their respective root directory (`attachments/`, `thumbnails/`,
  `exports/`) and are resolved against the app data directory at read time.
- This makes the entire app data directory portable (e.g. copyable to
  another machine) without breaking references.

## File-Name Sanitization

- Original filenames are preserved only as metadata (`original_filename`)
  for display and export; they are never used directly as the on-disk
  filename.
- On-disk filenames are always `<uuid>.<normalized-extension>`, eliminating
  path traversal, reserved-character, and collision concerns entirely (see
  [SECURITY.md](SECURITY.md)).
- Extensions are validated against an allowlist derived from the detected
  MIME type, not trusted from the user-supplied filename string.

## Duplicate Detection Using Hashes

- On import, the file is hashed (SHA-256) before being copied in.
- If `content_hash` matches an existing `attachments` row, the importer can
  offer to reuse the existing stored file (link the same `relative_path`
  from a new `attachments` row) instead of duplicating bytes on disk —
  exact policy (dedupe vs. always copy) is a Phase 3 decision, but the hash
  column is captured from the start.

## Safe Deletion

- Deleting an attachment (permanently, from Trash purge) is a two-step
  repository operation: delete the DB row, then delete the file — performed
  so that a crash between steps leaves, at worst, an orphaned file (safe) 
  rather than a DB row pointing at a missing file (unsafe/confusing).
- Files are never deleted based on user-suppliable paths; only via the
  UUID-derived path stored in the owning `attachments` row.

## Orphan File Cleanup

- A maintenance routine (run on demand, not automatically in the background)
  scans `attachments/` and `thumbnails/` for files with no matching
  `attachments` row and offers to remove them.
- This routine only ever deletes files strictly inside the app-managed
  `attachments/`/`thumbnails/` roots, matched by the expected
  `<uuid>.<ext>` naming pattern — never a heuristic path guess.

## Backup and Restore Process — **backup implemented Phase C; restore deferred**

- **Backup** (implemented): SQLite's own online backup API produces a
  consistent snapshot of the live (possibly WAL-mode, possibly
  concurrently-written) database; the snapshot plus every referenced
  attachment file are archived into a single `.nexabackup` file under
  `backups/` — see "Backup Directory" above and
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).
- **Restore** (deferred): the original plan of "verify integrity, then
  atomically replace the live database and attachments tree, with the
  previous state moved aside so a failed restore can roll back" was judged
  to need more design/validation time than this phase had — safely
  pausing all live database connections and autosave/recovery-draft writes
  across the whole running application during the swap was not solved
  here. No restore code path exists; see
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#known-limitations) for
  the full reasoning and what a future phase would need to add.
