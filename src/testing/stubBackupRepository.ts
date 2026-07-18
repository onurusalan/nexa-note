import type { BackupRepository } from "../repositories/backupRepository";

/** Mirrors `createStubRepository` (see `stubRepository.ts`) for {@link BackupRepository}. */
export function createStubBackupRepository(
  overrides: Partial<BackupRepository> = {},
): BackupRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub backup repository: ${name} was called without an override`);
    };

  return {
    listBackups: overrides.listBackups ?? notImplemented("listBackups"),
    createBackup: overrides.createBackup ?? notImplemented("createBackup"),
    verifyBackup: overrides.verifyBackup ?? notImplemented("verifyBackup"),
    revealBackupInFinder: overrides.revealBackupInFinder ?? notImplemented("revealBackupInFinder"),
    deleteBackup: overrides.deleteBackup ?? notImplemented("deleteBackup"),
  };
}
