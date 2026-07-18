import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBackupRepository } from "../backupRepository";
import {
  BackupInProgressError,
  BackupIntegrityFailedError,
  BackupInvalidError,
  BackupMissingFileError,
  BackupUnsupportedError,
} from "../../domain/errors";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

function backupRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    status: "ready",
    sizeBytes: 1024,
    schemaVersion: 5,
    pageCount: 3,
    attachmentCount: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
    verifiedAt: "2026-01-01T00:00:01.000Z",
    failureReasonCode: null,
    trigger: "manual",
    ...overrides,
  };
}

describe("backupRepository", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("parses a list of backup records, newest first as returned by the command", async () => {
    invokeMock.mockResolvedValueOnce([backupRow(), backupRow({ id: "22222222-2222-4222-8222-222222222222" })]);
    const repo = createBackupRepository();
    const backups = await repo.listBackups();
    expect(backups).toHaveLength(2);
    expect(backups[0]?.status).toBe("ready");
    expect(invokeMock).toHaveBeenCalledWith("list_backups");
  });

  it("never exposes relative_path/hashes on the parsed record", async () => {
    invokeMock.mockResolvedValueOnce(backupRow());
    const repo = createBackupRepository();
    const backup = await repo.createBackup();
    expect(backup).not.toHaveProperty("relativePath");
    expect(backup).not.toHaveProperty("databaseSha256");
    expect(backup).not.toHaveProperty("archiveSha256");
  });

  it("maps backup_in_progress to BackupInProgressError", async () => {
    invokeMock.mockRejectedValueOnce("backup_in_progress");
    const repo = createBackupRepository();
    await expect(repo.createBackup()).rejects.toBeInstanceOf(BackupInProgressError);
  });

  it("maps backup_missing_file to BackupMissingFileError", async () => {
    invokeMock.mockRejectedValueOnce("backup_missing_file");
    const repo = createBackupRepository();
    await expect(repo.verifyBackup("some-id")).rejects.toBeInstanceOf(BackupMissingFileError);
  });

  it("maps backup_invalid to BackupInvalidError", async () => {
    invokeMock.mockRejectedValueOnce("backup_invalid");
    const repo = createBackupRepository();
    await expect(repo.verifyBackup("some-id")).rejects.toBeInstanceOf(BackupInvalidError);
  });

  it("maps backup_integrity_failed to BackupIntegrityFailedError", async () => {
    invokeMock.mockRejectedValueOnce("backup_integrity_failed");
    const repo = createBackupRepository();
    await expect(repo.verifyBackup("some-id")).rejects.toBeInstanceOf(BackupIntegrityFailedError);
  });

  it("maps backup_unsupported to BackupUnsupportedError", async () => {
    invokeMock.mockRejectedValueOnce("backup_unsupported");
    const repo = createBackupRepository();
    await expect(repo.verifyBackup("some-id")).rejects.toBeInstanceOf(BackupUnsupportedError);
  });

  it("invokes delete_backup with the given id", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const repo = createBackupRepository();
    await repo.deleteBackup("some-id");
    expect(invokeMock).toHaveBeenCalledWith("delete_backup", { backupId: "some-id" });
  });

  it("invokes reveal_backup_in_finder with the given id", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const repo = createBackupRepository();
    await repo.revealBackupInFinder("some-id");
    expect(invokeMock).toHaveBeenCalledWith("reveal_backup_in_finder", { backupId: "some-id" });
  });

  it("has no restoreBackup method — restore is deferred in this phase", () => {
    const repo: object = createBackupRepository();
    expect((repo as Record<string, unknown>).restoreBackup).toBeUndefined();
  });
});
