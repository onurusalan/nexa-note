import { useCallback, useEffect, useState } from "react";
import { useVersionRepository } from "../app/RepositoryContext";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { PageVersion } from "../domain/version";

export type VersionListState =
  | { status: "loading" }
  | { status: "success"; data: PageVersion[] }
  | { status: "error"; message: string };

export interface UseVersionHistoryResult {
  listState: VersionListState;
  reload: () => void;
  isSavingManual: boolean;
  manualSaveError: string | null;
  saveManualVersion: (label: string) => Promise<boolean>;
  isRestoring: boolean;
  restoreError: string | null;
  restoreVersion: (versionId: string) => Promise<boolean>;
}

/**
 * Owns the version-history panel's data: the list (newest first, per
 * `VersionRepository.listVersions`), manual "Save version", and restore.
 * `onRestored` is called with the restored title/blocks after a
 * successful restore so the caller can refresh the editor and page title
 * without a stale autosave overwrite — see
 * docs/VERSION_HISTORY_ARCHITECTURE.md "Restore Flow".
 */
export function useVersionHistory(
  pageId: string,
  open: boolean,
  onRestored: () => void,
): UseVersionHistoryResult {
  const versionRepository = useVersionRepository();
  const [listState, setListState] = useState<VersionListState>({ status: "loading" });
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [manualSaveError, setManualSaveError] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => setReloadToken((t) => t + 1), []);

  useEffect(() => {
    if (!open) return; // don't fetch (or hold a stale-repo dependency on) a closed/never-opened panel

    let cancelled = false;
    setListState({ status: "loading" });
    versionRepository
      .listVersions(pageId)
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useVersionHistory", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [versionRepository, pageId, open, reloadToken]);

  const saveManualVersion = useCallback(
    async (label: string): Promise<boolean> => {
      setIsSavingManual(true);
      setManualSaveError(null);
      try {
        const trimmed = label.trim();
        await versionRepository.createManualVersion({
          pageId,
          label: trimmed.length > 0 ? trimmed : null,
        });
        reload();
        return true;
      } catch (error) {
        logDevError("useVersionHistory.saveManualVersion", error);
        setManualSaveError(toUserMessage(error));
        return false;
      } finally {
        setIsSavingManual(false);
      }
    },
    [versionRepository, pageId, reload],
  );

  const restoreVersion = useCallback(
    async (versionId: string): Promise<boolean> => {
      setIsRestoring(true);
      setRestoreError(null);
      try {
        await versionRepository.restorePageVersion(pageId, versionId);
        reload();
        onRestored();
        return true;
      } catch (error) {
        logDevError("useVersionHistory.restoreVersion", error);
        setRestoreError(toUserMessage(error));
        return false;
      } finally {
        setIsRestoring(false);
      }
    },
    [versionRepository, pageId, reload, onRestored],
  );

  return {
    listState,
    reload,
    isSavingManual,
    manualSaveError,
    saveManualVersion,
    isRestoring,
    restoreError,
    restoreVersion,
  };
}
