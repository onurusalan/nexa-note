import type { BackupRepository } from "../../src/repositories/backupRepository";
import { BackupInProgressError, BackupInvalidError, BackupMissingFileError } from "../../src/domain/errors";
import type { BackupRecord } from "../../src/domain/version";

/**
 * In-memory `BackupRepository` for the Playwright browser fixture — no
 * real filesystem/SQLite work (that's Rust-only, real-only, covered by
 * `src-tauri/src/backup.rs`'s own test suite), just enough behavior to
 * exercise the Backups view's list/create/verify/reveal/delete UI flow
 * and its progress/status states deterministically. `verifyBackup` can be
 * told to simulate finding a backup invalid via `markInvalidOnVerify`.
 */
export function createInMemoryBackupRepository(): BackupRepository {
  const backups = new Map<string, BackupRecord>();
  let counter = 0;
  let creating = false;
  const invalidIds = new Set<string>();

  return {
    async listBackups(): Promise<BackupRecord[]> {
      return Array.from(backups.values()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },

    async createBackup(): Promise<BackupRecord> {
      if (creating) throw new BackupInProgressError();
      creating = true;
      try {
        counter += 1;
        const id = `backup-${counter}`;
        const record: BackupRecord = {
          id,
          status: "ready",
          sizeBytes: 4096 * counter,
          schemaVersion: 5,
          pageCount: 1,
          attachmentCount: 0,
          createdAt: new Date().toISOString(),
          verifiedAt: new Date().toISOString(),
          failureReasonCode: null,
          trigger: "manual",
        };
        backups.set(id, record);
        return record;
      } finally {
        creating = false;
      }
    },

    async verifyBackup(backupId: string): Promise<BackupRecord> {
      const existing = backups.get(backupId);
      if (!existing) throw new BackupMissingFileError(backupId);
      if (invalidIds.has(backupId)) {
        const invalid: BackupRecord = { ...existing, status: "invalid", verifiedAt: new Date().toISOString() };
        backups.set(backupId, invalid);
        throw new BackupInvalidError(backupId, "simulated invalid backup");
      }
      const verified: BackupRecord = { ...existing, verifiedAt: new Date().toISOString() };
      backups.set(backupId, verified);
      return verified;
    },

    async revealBackupInFinder(backupId: string): Promise<void> {
      if (!backups.has(backupId)) throw new BackupMissingFileError(backupId);
    },

    async deleteBackup(backupId: string): Promise<void> {
      if (!backups.has(backupId)) throw new BackupMissingFileError(backupId);
      backups.delete(backupId);
    },
  };
}
