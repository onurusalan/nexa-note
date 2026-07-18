import { invoke } from "@tauri-apps/api/core";
import {
  AppError,
  BackupCreationFailedError,
  BackupInProgressError,
  BackupIntegrityFailedError,
  BackupInvalidError,
  BackupMissingFileError,
  BackupUnsupportedError,
  DatabaseError,
  StorageUnavailableError,
} from "../domain/errors";
import { backupRecordDtoSchema, dtoToBackupRecord, type BackupRecord } from "../domain/version";

/**
 * All operations are typed Rust commands (`src-tauri/src/backup.rs`) —
 * there is no `SqlDriver`-backed fallback the way page/version
 * repositories have one, since backup creation/verification is
 * fundamentally filesystem + SQLite-online-backup work that only the Rust
 * side can perform. Tests inject a fake implementation instead (see
 * `src/testing/stubBackupRepository.ts`,
 * `e2e/fixtures/inMemoryBackupRepository.ts`).
 *
 * **`restoreBackup` is deliberately not part of this interface.** Backup
 * restore (destructively replacing the live database/attachment tree) is
 * not implemented in this phase — see docs/BACKUP_AND_RECOVERY.md "Known
 * Limitations — Restore Deferred". No UI may expose a restore action for
 * backups.
 */
export interface BackupRepository {
  /** Newest first. */
  listBackups(): Promise<BackupRecord[]>;
  createBackup(): Promise<BackupRecord>;
  verifyBackup(backupId: string): Promise<BackupRecord>;
  revealBackupInFinder(backupId: string): Promise<void>;
  deleteBackup(backupId: string): Promise<void>;
}

function parseBackupRecord(dto: unknown): BackupRecord {
  const result = backupRecordDtoSchema.safeParse(dto);
  if (!result.success) {
    throw new DatabaseError("Malformed backup record returned by the backup command", {
      cause: result.error,
    });
  }
  return dtoToBackupRecord(result.data);
}

function mapBackupError(code: unknown, backupId?: string): never {
  switch (code) {
    case "backup_in_progress":
      throw new BackupInProgressError();
    case "backup_missing_file":
      throw new BackupMissingFileError(backupId ?? "unknown");
    case "backup_invalid":
      throw new BackupInvalidError(backupId ?? "unknown", "structural verification failed");
    case "backup_integrity_failed":
      throw new BackupIntegrityFailedError(backupId ?? "unknown", "hash or SQLite integrity mismatch");
    case "backup_unsupported":
      throw new BackupUnsupportedError("unsupported archive format version");
    case "backup_creation_failed":
      throw new BackupCreationFailedError(typeof code === "string" ? code : "unknown failure");
    case "storage_unavailable":
      throw new StorageUnavailableError("backup storage location could not be accessed");
    default:
      throw new DatabaseError(typeof code === "string" ? code : "Unexpected backup error", {
        cause: code,
      });
  }
}

async function withErrorWrapping<T>(fn: () => Promise<T>, backupId?: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    mapBackupError(error, backupId);
  }
}

/** Production implementation — invokes the Rust commands directly. */
export function createBackupRepository(): BackupRepository {
  return {
    listBackups: () =>
      withErrorWrapping(async () => {
        const rows = await invoke<unknown[]>("list_backups");
        return rows.map(parseBackupRecord);
      }),
    createBackup: () =>
      withErrorWrapping(async () => parseBackupRecord(await invoke<unknown>("create_backup"))),
    verifyBackup: (backupId) =>
      withErrorWrapping(
        async () => parseBackupRecord(await invoke<unknown>("verify_backup", { backupId })),
        backupId,
      ),
    revealBackupInFinder: (backupId) =>
      withErrorWrapping(async () => {
        await invoke("reveal_backup_in_finder", { backupId });
      }, backupId),
    deleteBackup: (backupId) =>
      withErrorWrapping(async () => {
        await invoke("delete_backup", { backupId });
      }, backupId),
  };
}
