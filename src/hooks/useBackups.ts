import { useCallback, useEffect, useState } from "react";
import { useBackupRepository } from "../app/RepositoryContext";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { BackupRecord } from "../domain/version";

export type BackupListState =
  | { status: "loading" }
  | { status: "success"; data: BackupRecord[] }
  | { status: "error"; message: string };

export interface UseBackupsResult {
  listState: BackupListState;
  reload: () => void;
  isCreating: boolean;
  createError: string | null;
  createBackup: () => Promise<void>;
  /** Backup id currently being verified/deleted, or `null`. Used to disable per-row actions while in flight without a global lock in the UI. */
  busyBackupId: string | null;
  actionError: string | null;
  verifyBackup: (backupId: string) => Promise<void>;
  revealBackup: (backupId: string) => Promise<void>;
  deleteBackup: (backupId: string) => Promise<void>;
}

/** Owns the Backups view's data: list, create, verify, reveal, delete. No `restoreBackup` — see `BackupRepository`'s doc comment. */
export function useBackups(): UseBackupsResult {
  const backupRepository = useBackupRepository();
  const [listState, setListState] = useState<BackupListState>({ status: "loading" });
  const [reloadToken, setReloadToken] = useState(0);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [busyBackupId, setBusyBackupId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reload = useCallback(() => setReloadToken((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setListState({ status: "loading" });
    backupRepository
      .listBackups()
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useBackups", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [backupRepository, reloadToken]);

  const createBackup = useCallback(async () => {
    setIsCreating(true);
    setCreateError(null);
    try {
      await backupRepository.createBackup();
      reload();
    } catch (error) {
      logDevError("useBackups.createBackup", error);
      setCreateError(toUserMessage(error));
    } finally {
      setIsCreating(false);
    }
  }, [backupRepository, reload]);

  const verifyBackup = useCallback(
    async (backupId: string) => {
      setBusyBackupId(backupId);
      setActionError(null);
      try {
        await backupRepository.verifyBackup(backupId);
        reload();
      } catch (error) {
        logDevError("useBackups.verifyBackup", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyBackupId(null);
      }
    },
    [backupRepository, reload],
  );

  const revealBackup = useCallback(
    async (backupId: string) => {
      setBusyBackupId(backupId);
      setActionError(null);
      try {
        await backupRepository.revealBackupInFinder(backupId);
      } catch (error) {
        logDevError("useBackups.revealBackup", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyBackupId(null);
      }
    },
    [backupRepository],
  );

  const deleteBackup = useCallback(
    async (backupId: string) => {
      setBusyBackupId(backupId);
      setActionError(null);
      try {
        await backupRepository.deleteBackup(backupId);
        reload();
      } catch (error) {
        logDevError("useBackups.deleteBackup", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyBackupId(null);
      }
    },
    [backupRepository, reload],
  );

  return {
    listState,
    reload,
    isCreating,
    createError,
    createBackup,
    busyBackupId,
    actionError,
    verifyBackup,
    revealBackup,
    deleteBackup,
  };
}
