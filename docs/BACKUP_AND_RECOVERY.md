# Backup and Recovery Architecture (Phase C)

Two related but distinct systems:

1. **Crash/interrupted-session recovery** — a lightweight, single-row-per-page
   draft written on a fast debounce, detected on the next page load, and
   promotable to canonical content. Covers "the app was killed before the
   normal autosave landed."
2. **Verified local backups** — a whole-application `.nexabackup` archive
   (consistent SQLite snapshot + every referenced attachment file), created on
   demand, verified for structural/integrity correctness, listed, revealed in
   Finder, and deleted. **Restore is not implemented in this phase** — see
   "Known Limitations — Restore Deferred" below.

See also [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md)
(page-level historical snapshots — a different feature, though restoring a
recovery draft also creates a version-history entry) and
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md).

## Recovery Drafts

### Schema

```sql
CREATE TABLE page_recovery_drafts (
  page_id TEXT PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content_json TEXT NOT NULL,
  content_schema_version INTEGER NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  editor_session_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  base_saved_hash TEXT NULL
);
```

`page_id` is the primary key — at most one draft per page, continually
overwritten in place (`INSERT ... ON CONFLICT(page_id) DO UPDATE`), never
appended. `base_saved_hash` records the canonical content hash the draft was
edited on top of (recorded but not currently read by any comparison — reserved
for a possible future three-way distinction between "draft matches canonical"
and "draft matches an intermediate state"; today, detection only compares the
draft's own `content_hash` against the *current* canonical hash — see
"Recovery Detection").

### Recovery Draft Write Policy

`useRecoveryDraftAutosave` (`src/hooks/useRecoveryDraftAutosave.ts`) — a
second, independent `createAutosaveController` instance (the same
framework-agnostic controller `usePageContentAutosave` uses, reused rather
than duplicated) wired to the editor's `onChange` alongside the canonical
autosave controller:

- Debounce: **1500ms** (`RECOVERY_DRAFT_DEBOUNCE_MS`) — faster than canonical
  save's 600ms would suggest is meaningfully different, but the two exist for
  different reasons (canonical save is the source of truth; the draft is a
  safety net for content that hasn't reached canonical save yet), and a
  slightly-slower draft debounce means a canonical save that succeeds first
  has already deleted the session's draft server-side before the draft write
  would even fire in the common case.
- One row per page (upsert, never append) — see "Schema" above.
- Never surfaces a status to the UI — a failed draft write is logged
  (`logDevError`) but never rethrown into the editor's visible save-status
  indicator, since it is a best-effort safety net, not the primary
  persistence path; the canonical autosave indicator is the only one the user
  sees.
- Does not write while previewing history/recovery (`VersionHistoryPanel`/
  `RecoveryBanner`'s preview never mounts a real editor, so there is no
  `onChange` to trigger a draft write in the first place — see
  [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md#preview-architecture)).

**Known simplification**: the draft controller does not special-case "content
now exactly matches canonical" to skip the write entirely (unlike the
canonical autosave controller's own dedup, which *does* skip re-saving
identical content). In practice this means a draft row briefly reappears
after every edit even once content has genuinely settled back to what's
canonical, until the *canonical* save's own debounce clears it server-side a
moment later. This is judged safe because **detection** (see below) always
compares hashes and never shows a banner for a draft that matches canonical —
the write itself is slightly wasteful in this one case, never incorrect.

### Recovery Cleanup Policy

A draft is removed when:

- **Canonical save succeeds**, for the *same editor session* — the last
  statement of `save_page_content_versioned`'s transaction is
  `DELETE FROM page_recovery_drafts WHERE page_id = ? AND editor_session_id
  = ?`. Scoped to the saving session specifically so a stale/older session's
  draft for the same page (if one somehow existed — e.g. two windows open on
  the same page) is never silently discarded by a different session's save.
- **The user explicitly discards it** — `RecoveryRepository.discardDraft`, a
  single `DELETE FROM page_recovery_drafts WHERE page_id = ?`. Never touches
  canonical content, versions, or attachments.
- **The user restores it successfully** — `restore_recovery_draft`'s
  transaction deletes the draft as its last step, after promoting its content
  to canonical and recording the `recovered` version.

**Never** removed merely because the application opened, or because a page
was merely viewed — a draft is user-actionable state, not transient cache.

### Editor Session IDs

See
[VERSION_HISTORY_ARCHITECTURE.md#editor-session-handling](VERSION_HISTORY_ARCHITECTURE.md#editor-session-handling)
— `src/lib/editorSession.ts`, one random UUID per renderer session, used only
to scope draft-cleanup-on-save so an older session's draft survives a newer
session's unrelated save.

### Recovery Detection

`useRecoveryDetection` (`src/hooks/useRecoveryDetection.ts`), run once per
page load (in `PageView.tsx`'s `PageBody`, alongside the content fetch):

1. Fetch the page's draft (if any) via `RecoveryRepository.getDraft`.
2. If none exists, resolve to `"none"`.
3. If one exists, compute the canonical content's hash (same
   `computeVersionHash` formula, over the just-loaded title + serialized
   content + schema version) and compare against the draft's own stored
   `content_hash` (`isRecoveryDraftMeaningfullyDifferent`,
   `src/domain/version.ts`).
4. Identical hash → treated as `"none"` (the previous session's last autosave
   in fact landed safely; the leftover draft row is not shown as
   "recoverable" — it will still get cleaned up the next time that page is
   genuinely edited and saved again).
5. Different hash → `"found"`, and `PageBody` renders `RecoveryBanner`.

**Never throws into the render tree.** A failure fetching the draft (e.g. no
real recovery repository behind a test harness, or a genuine I/O error)
degrades to `"none"` rather than breaking page rendering — recovery detection
is explicitly non-critical-path.

Runs once per page load against the just-loaded canonical snapshot, not on
every subsequent live edit — the point is to compare against what was
*already saved* before this session began, not to re-run continuously as the
user types (that would be answering a different, uninteresting question).

### Recovery UI

`RecoveryBanner` (`src/components/recovery/RecoveryBanner.tsx`) — a
non-blocking `role="alert"` banner rendered above the editor (not a modal;
the user can keep working while it's visible):

- "Unsaved changes from a previous session were found (from `<date>`)."
- **Preview** (toggle) — shows the draft's title + a plain-text rendering of
  its content (same local extraction approach as version-history preview; no
  editable surface is ever created).
- **Restore changes** — calls `RecoveryRepository.restoreDraft`, then
  `onResolved(true)`, which the caller (`PageView.tsx`) uses to trigger the
  same "remount via `contentRefreshToken`" refresh
  [VERSION_HISTORY_ARCHITECTURE.md#restore-flow](VERSION_HISTORY_ARCHITECTURE.md#restore-flow)
  uses for version restores — no live-patch, no stale-autosave risk.
- **Discard** — gated by a destructive `ConfirmationDialog` ("This only
  removes the recovered draft — your currently saved content is not
  affected."), then `onResolved(false)` (hides the banner; no content
  refresh needed, since canonical content was never touched).

### Recovery Restore (Transaction)

`restore_recovery_draft(page_id)` (`src-tauri/src/db.rs`), one transaction:

1. Read the draft (fails with `recovery_not_found` if none).
2. Read current canonical state.
3. Insert a `before_restore` version of the *current* canonical state
   (`created_by_action: "restore_recovery_draft"`) — the same undo-safety
   mechanism version restore uses.
4. `UPDATE pages`/`UPDATE page_contents` with the draft's title/content.
5. Insert a `recovered` version recording the newly-canonical (promoted)
   state.
6. Delete the draft row.
7. Commit.

A failed restore (e.g. the draft disappeared between detection and the
restore click) leaves canonical content provably untouched — the same
rollback guarantee `restore_page_version` has.

## Verified Local Backups

### Schema

```sql
CREATE TABLE backup_records (
  id TEXT PRIMARY KEY,
  relative_path TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('creating', 'ready', 'invalid', 'failed', 'restored')),
  database_sha256 TEXT NOT NULL CHECK (length(database_sha256) = 64),
  archive_sha256 TEXT NULL CHECK (archive_sha256 IS NULL OR length(archive_sha256) = 64),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  schema_version INTEGER NOT NULL,
  page_count INTEGER NOT NULL CHECK (page_count >= 0),
  attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0),
  created_at TEXT NOT NULL,
  verified_at TEXT NULL,
  failure_reason_code TEXT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'automatic', 'before_restore'))
);
```

Metadata only — the archive itself lives on disk under the internal
`$APPDATA/backups/` directory, never in this row, never in the project
repository, never at a caller-supplied path. `relative_path` is validated
with the exact same canonicalize-and-`starts_with` check
(`verify_path_within_root`, shared with `attachments.rs`) before any
filesystem access — a caller-supplied or corrupted path can never be used
directly.

`trigger: 'automatic'` and the `restored` status are part of the schema for
forward-compatibility but are **not produced by any code in this phase** —
this phase implements manual backup creation only (see "Automatic Backup
Policy" below) and no restore path exists to ever set `status = 'restored'`.

### Backup Package Format

A `.nexabackup` file is a ZIP archive (via the `zip` crate, already a Cargo
dependency for read-only DOCX/XLSX/PPTX detection — see
[DEPENDENCIES.md](DEPENDENCIES.md)), using **only the `Stored` (uncompressed)
compression method** — `zip`'s `Stored` writer requires no compression codec,
so no new Cargo feature/dependency was needed to add archive-writing support
on top of the existing read-only usage.

```
manifest.json
database/nexanote.db
attachments/images/<sha2>/<sha4>/<hash>.<ext>
attachments/pdf/<sha2>/<sha4>/<hash>.<ext>
attachments/files/<sha2>/<sha4>/<hash>.<ext>
```

Attachment entries reuse the exact same hash-sharded relative path the live
attachment tree uses (see [FILE_STORAGE.md](FILE_STORAGE.md)) — no
reshaping, so a manual/future restore path could extract them directly into
place.

### Backup Manifest

```jsonc
{
  "format_version": 1,
  "app_version": "0.1.0",
  "database_schema_version": 5,
  "created_at": "2026-07-18T12:00:00.000Z",
  "backup_id": "<uuid>",
  "database_sha256": "<64-hex>",
  "page_count": 12,
  "version_count": 340,
  "attachment_metadata_count": 8,
  "physical_attachment_count": 7,
  "total_attachment_bytes": 4213112
}
```

No machine username, no absolute path, anywhere in the manifest. The
manifest is **untrusted on read** — `verify_backup` re-parses and validates
every field rather than assuming a `.nexabackup` file found on disk was
actually produced by this application (see "Backup Verification").
`physical_attachment_count` can be lower than `attachment_metadata_count`
when a referenced attachment file was missing from disk at backup time (see
"Attachment Backup" below) — this is recorded in the manifest, not hidden.

### Consistent SQLite Backup

`snapshot_database` (`src-tauri/src/backup.rs`) uses SQLite's own supported
online backup API via `rusqlite::backup::Backup` (the `backup` Cargo feature,
newly enabled on the existing `rusqlite` dependency — see
[DEPENDENCIES.md](DEPENDENCIES.md)) — `Backup::new(&live_connection, &mut
fresh_connection).run_to_completion(5, 10ms, None)`. This correctly handles
WAL mode and any in-flight writer on the live connection, unlike naively
copying the `.db`/`-wal`/`-shm` files, which can produce a torn/inconsistent
copy if a write is in progress. The live connection used is the same
`DbState`-held connection every other multi-statement command in this
codebase uses — no new/competing connection to the database file is opened.

After the snapshot completes, `PRAGMA integrity_check` and
`pragma_foreign_key_check` are run against the **snapshot** (not the live
database) before anything is archived — a snapshot that fails either check
aborts backup creation with `backup_integrity_failed` and the snapshot file
is deleted; no partial/corrupt archive is ever written to
`backup_records`/disk as `ready`.

### Attachment Backup

Reads the attachment inventory (`relative_path` per row) from the
**snapshot**, not the live database, so the manifest's counts are consistent
with the exact database bytes being archived:

1. Deduplicate by `relative_path` (a `HashSet`) — a physically deduplicated
   file (multiple attachment rows pointing at the same hash-named file) is
   only ever read/archived once.
2. Resolve each path via `verify_path_within_root` against the real
   attachments root — rejects traversal/absolute paths defensively, even
   though the only real producer of `relative_path` never emits one.
3. A resolved path that doesn't exist on disk is **silently excluded** from
   the archive (not a hard failure) — its absence is later detectable by
   comparing `physical_attachment_count` against `attachment_metadata_count`
   in the manifest, per "Backup Manifest" above.
4. Included files are streamed into the ZIP one at a time (`fs::read` +
   `zip.write_all`), not all held in memory simultaneously.
5. The live attachments tree is never modified by backup creation — files are
   only ever read.

### Backup Creation Flow

`create_backup` (`src-tauri/src/backup.rs`), user-facing action "Create
backup now":

1. Acquire the operation lock (`backup_in_progress` if another backup/verify/
   delete is already running — see "Operation Locking").
2. Insert a `backup_records` row with `status = 'creating'` immediately (so a
   crash mid-backup is visible as a `creating` row rather than silently
   missing).
3. `snapshot_database` (see above).
4. Verify the snapshot's own integrity before proceeding.
5. Build the manifest, compute `database_sha256`.
6. Write `manifest.json` + `database/nexanote.db` + every resolved attachment
   into a **staging** file (`<id>.nexabackup.tmp`).
7. Compute `archive_sha256` over the finished staging file.
8. Atomically `fs::rename` the staging file into its final `<id>.nexabackup`
   path — the same staging-then-finalize pattern already used for attachment
   writes (`finalize_into` in `attachments.rs`), so a reader can never
   observe a partially-written archive.
9. Update the `backup_records` row to `status = 'ready'`, with real hashes/
   size/counts and `verified_at` set (creation includes an implicit first
   verification).
10. Release the operation lock.

**Failure at any step**: the staging archive (and snapshot temp file, if
still present) is deleted; the `backup_records` row is updated to `status =
'failed'` with a safe `failure_reason_code`; **no previously-successful
backup is ever touched or deleted**; the active database and attachment tree
are never modified by a failed (or successful) backup creation.

### Automatic Backup Policy

**Not implemented in this phase.** Only `trigger: 'manual'` backups are ever
created — there is no scheduled/idle-triggered backup creation code path.
This was a deliberate scope decision to keep the shipped surface area
provably safe within the time available (see "Known Limitations" below); the
schema's `automatic`/`before_restore` trigger values and `restored` status
exist for forward-compatibility with a future phase, not because this phase
produces them.

### Backup Retention

**Not implemented in this phase**, for the same reason as automatic backups
— with no automatic-backup producer, an automatic retention policy has
nothing to prune yet. Manual deletion (`delete_backup`) is available and
sufficient for the manual-only creation model this phase ships.

### Backup List UI

`BackupsView` (`src/views/BackupsView.tsx`, routed at `/backups`, linked from
the sidebar next to Trash) shows, per backup: created date, trigger, status
badge, size, page/attachment counts, and last-verified timestamp when
present. **Never shown**: absolute path, database/archive hash, internal
UUID (the UUID exists only as a React list key and as the opaque id passed to
Rust commands — never rendered as text). Actions: "Create backup now"
(global), and per-row "Verify", "Reveal in Finder", "Delete backup"
(destructive-confirmed). **No restore button exists anywhere in this view or
codebase** — see "Known Limitations — Restore Deferred".

### Backup Verification

`verify_backup(backup_id)` (`src-tauri/src/backup.rs`), re-runnable any time
via the "Verify" button:

1. Resolve and read the archive file (missing → `backup_missing_file`).
2. If a stored `archive_sha256` exists, confirm it matches the file's actual
   bytes.
3. Open the ZIP and, for **every** entry: reject a name containing `..` or
   starting with `/` (traversal), reject a name outside the three known
   top-level prefixes (`manifest.json`, `database/`, `attachments/`), and
   reject a Unix-mode symlink bit (`mode & 0o170000 == 0o120000`) — the
   backup is invalid, not silently followed/extracted, if a symlink entry is
   present.
4. Parse `manifest.json`; reject a `format_version` newer than this build
   supports (`backup_unsupported`).
5. Read `database/nexanote.db`'s bytes; confirm its hash matches both the
   caller-supplied `database_sha256` *and* the manifest's own claimed hash
   (both must agree with the actual bytes).
6. Write those bytes to a temporary file and run `PRAGMA integrity_check` +
   `pragma_foreign_key_check` against it — either failing marks the backup
   `backup_integrity_failed`.
7. Update `backup_records.status` to `ready` (all checks passed) or `invalid`
   (any check failed, with `failure_reason_code` recorded) and
   `verified_at`.

An **invalid** backup is clearly marked in the UI (a red "Invalid" status
badge) and — since no restore action exists at all in this phase — cannot be
acted on further beyond Reveal/Delete.

### Backup Restore

**Deferred — see "Known Limitations — Restore Deferred" immediately below.**
No `restore_backup` Rust command, no `BackupRepository.restoreBackup` method,
no restore button anywhere in the UI.

## Operation Locking

`BackupState(Mutex<bool>)` (`src-tauri/src/backup.rs`), managed as Tauri
state alongside `DbState`. `OperationGuard::acquire` sets the flag (returning
`backup_in_progress` if already set) and its `Drop` impl always clears it —
including on an early `?`-propagated error or a panic (the mutex lock itself
uses `unwrap_or_else(|poisoned| poisoned.into_inner())`, recovering from a
poisoned mutex rather than permanently deadlocking every future backup
operation). `create_backup`, `verify_backup`, and `delete_backup` all acquire
this guard, so at most one of them runs at a time; `list_backups` and
`reveal_backup_in_finder` do not (pure reads/OS calls with no shared mutable
state to protect).

## Capability Changes

**None.** No new `fs:*`/`dialog:*`/`shell:*`/`process:*` Tauri capability was
added — see `src-tauri/capabilities/default.json` (unchanged from Phase B:
`core:default`, `opener:default`, `sql:default`, `sql:allow-execute`). All
backup filesystem/process work happens inside narrowly-scoped
`#[tauri::command]` functions using `std::process::Command` directly (for
"Reveal in Finder", mirroring the existing attachment-reveal mechanism) —
never a capability grant to the frontend.

## Error Model

New `AppErrorCode` values (see `src/domain/errors.ts`): `VERSION_NOT_FOUND`,
`VERSION_INVALID`, `RECOVERY_NOT_FOUND`, `RECOVERY_STALE`,
`BACKUP_IN_PROGRESS`, `RESTORE_IN_PROGRESS` (reserved — no restore path
exists to throw it yet), `BACKUP_CREATION_FAILED`, `BACKUP_INVALID`,
`BACKUP_UNSUPPORTED`, `BACKUP_MISSING_FILE`, `BACKUP_INTEGRITY_FAILED`,
`BACKUP_SCHEMA_TOO_NEW` (reserved), `BACKUP_RESTORE_FAILED` (reserved),
`STORAGE_UNAVAILABLE`. Each has safe, non-leaking copy in
`src/lib/errorMessages.ts`'s `toUserMessage` switch — never SQL text,
filesystem paths, or Rust panic messages.

## Autosave Integration

Verified explicitly by tests (see "Vitest Tests"/"Playwright Tests" in
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) and below):
normal editing still saves canonical content; a successful save may create an
automatic version; a matching recovery draft is cleared after a successful
save from the same editor session; history/recovery preview never triggers
autosave or a recovery-draft write; restore (of either a version or a
recovery draft) never leaves a stale editor overwriting the just-restored
content, because the editor is remounted, not live-patched.

## Security

- No network requests anywhere in the backup/recovery code paths — grep
  confirms no `fetch`/`XMLHttpRequest`/`invoke`-to-a-network-command exists
  in `backup.rs`, `db.rs`'s new commands, or any of the new TypeScript
  repository/hook files.
- No remote backup destination, no cloud SDK, no HTTP capability.
- No page content, recovery draft content, or backup archive contents are
  ever logged — `logDevError` logs only operation name, error code, and
  (dev-console only) the *message* of an underlying cause, never a value
  containing document text.
- No PDF text is logged (unchanged from Phase B; nothing in this phase reads
  PDF text at all).
- No password of any kind is stored (nothing in this phase involves
  passwords).
- No absolute path is ever persisted to SQLite or returned to the frontend —
  `backup_records.relative_path` is relative to the internal backups root;
  `BackupRecordDto` (what actually crosses the IPC boundary) doesn't even
  include that field.
- No executable content is ever extracted/executed — no extraction happens
  at all in this phase (no restore).
- Archive traversal and symlink entries are rejected during verification
  (see "Backup Verification").
- Active user data (database, attachments) is never modified by backup
  creation or verification — only read.

## Tests

**Migration**: see
[VERSION_HISTORY_ARCHITECTURE.md#migration-tests](VERSION_HISTORY_ARCHITECTURE.md#migration-tests)
(covers all three Phase C tables in one file).

**Rust** (`src-tauri/src/backup.rs`'s `tests` module, 12 tests): a real
SQLite snapshot via the online backup API passes integrity check; a full
archive round-trip (real snapshot + real attachment file + manifest) verifies
successfully; a traversal entry (`../../etc/passwd`) is rejected; a missing
manifest is rejected; a wrong/mismatched database hash is rejected; a corrupt
SQLite payload fails its integrity check; an unsupported future
`format_version` is rejected; the operation guard rejects concurrent
acquisition and correctly releases after `Drop`; `verify_path_within_root`
rejects a backup path escaping the backups root.

**Vitest** (`src/repositories/__tests__/backupRepository.test.ts`, 10 tests,
mocking `@tauri-apps/api/core`'s `invoke`): list/create parse the Rust DTO
shape correctly and never expose `relativePath`/hash fields; each backup
error code maps to its typed `AppError` subclass; delete/reveal invoke the
correct command with the correct id; the repository interface has no
`restoreBackup` method at all (a structural assertion that restore truly
isn't exposed).

Recovery repository tests are in
`src/repositories/__tests__/recoveryRepository.test.ts` (7 tests, real temp
SQLite): draft upsert/read-back, upsert-replaces-not-appends, discard leaves
canonical content untouched, restore promotes draft to canonical + clears it,
restoring a missing draft fails cleanly, and
`isRecoveryDraftMeaningfullyDifferent` correctly distinguishes an
identical-hash draft from a genuinely different one.

**React integration**: `src/components/recovery/__tests__/RecoveryBanner.test.tsx`
(5 tests) — banner renders, preview is read-only, restore calls the
repository and reports `restored: true`, discard requires confirmation and
reports `restored: false`. `src/views/__tests__/BackupsView.test.tsx`
(8 tests) — empty state, list rendering, create with progress state and
error handling, verify, an invalid backup shows no restore action anywhere in
the view, delete requires confirmation, reveal calls the repository.

**Playwright** (`e2e/versionHistoryAndBackups.spec.ts`'s `crash recovery` and
`backups` describe blocks, 9 tests, real WebKit): a seeded recovery draft
(`?seedRecoveryDraft=1` — see `e2e/fixtures/harnessMain.tsx`) shows the
banner, its preview, and can be restored into the visible editor; discard
requires confirmation and leaves canonical content untouched; a page with no
draft shows no banner; the Backups view's empty state, create-then-Ready
flow, verify, delete-with-confirmation, the explicit absence of any restore
button, and reveal-in-Finder being clickable without error. A combined "no
external network requests" test exercises recovery-restore, manual
version-save, and backup-creation together and asserts zero non-local
requests.

## Performance

- Recovery-draft writes are debounced (1500ms) and single-row (upsert, never
  append) — bounded, not unbounded growth.
- Backup creation streams attachment files one at a time rather than loading
  them all into memory simultaneously.
- The SQLite online-backup step runs in small page increments
  (`run_to_completion(5, 10ms, None)`) rather than one giant blocking copy,
  though — since it currently runs synchronously inside the `create_backup`
  command — a very large database will still block that command's return
  until the whole snapshot completes; no progress callback is wired to the
  UI in this phase (the "Creating backup…" button label is the only
  in-flight indicator).
- Deduplicated attachment files are archived exactly once regardless of how
  many attachment rows reference them.

## Known Limitations

- **Restore is deferred — the single largest scope decision in this phase.**
  Safely swapping the live database and attachment tree out from under a
  running application — atomically, with a provable "never leave the app in
  a half-old-half-new state, and never destroy live data if any step fails"
  guarantee — requires closing/reopening the live `DbState`/SQL-plugin
  connections, pausing autosave/recovery-draft writes across the whole
  application, and an atomic directory-replacement strategy that was not
  designed or validated in the time available for this phase. Rather than
  ship an unsafe or partially-tested restore path, this phase implements and
  ships the complete, safe subset: **creation and verification**. No
  `restore_backup` command exists; no `BackupRepository.restoreBackup`
  method exists; no UI exposes a restore action anywhere. This is the
  explicit, intended stopping point for Phase C backups, not an oversight.
- No automatic/scheduled backups and no retention policy — see "Automatic
  Backup Policy"/"Backup Retention" above.
- No progress percentage during backup creation, only an in-flight/idle
  state.
- A missing attachment file is silently excluded from a backup rather than
  failing the whole backup — recorded in the manifest's count mismatch, not
  surfaced as a distinct UI warning in this phase.
- **Phase 14's search tables need no special backup treatment.** `database/
  nexanote.db` is the entire SQLite file (via the consistent online-backup
  API above), so `search_documents`/`search_documents_fts`/
  `search_index_meta` are captured automatically as part of the same
  snapshot — no separate export step, no risk of the search index and the
  rest of the database diverging within one backup. They are, however,
  fully derived/rebuildable data (see
  [SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md)) — a restore path,
  when eventually built, could just as validly ship a backup with the
  search tables stripped and rely on `SearchRepository.rebuildIndex` to
  repopulate them from the restored pages/whiteboards, rather than treating
  them as data that must itself survive a restore intact.

## Explicit Phase D+ Deferral

Backup restore (the deferred piece above), automatic/scheduled backups,
backup retention policy, cloud/remote backup destinations, encrypted/
password-protected backups (explicitly out of scope per this project's
principles, not merely deferred), and any UI surfacing of the
`automatic`/`before_restore`/`restored` schema values this phase's schema
reserves but does not yet produce.
