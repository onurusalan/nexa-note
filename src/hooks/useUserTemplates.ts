import { useCallback, useEffect, useState } from "react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Whiteboard } from "../domain/whiteboard";

export type UserTemplateListState =
  | { status: "loading" }
  | { status: "success"; data: Whiteboard[] }
  | { status: "error"; message: string };

export interface UseUserTemplatesResult {
  listState: UserTemplateListState;
  reload: () => void;
  busyTemplateId: string | null;
  actionError: string | null;
  updateMetadata: (
    id: string,
    input: { title: string; description: string | null; category: string | null },
  ) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  deletePermanently: (id: string) => Promise<void>;
  createFromTemplate: (templateId: string) => Promise<Whiteboard | null>;
}

/** Owns the Whiteboards home view's "Templates" tab data — list, rename/recategorize, duplicate, delete, use. */
export function useUserTemplates(): UseUserTemplatesResult {
  const whiteboardRepository = useWhiteboardRepository();
  const [listState, setListState] = useState<UserTemplateListState>({ status: "loading" });
  const [reloadToken, setReloadToken] = useState(0);
  const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reload = useCallback(() => setReloadToken((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setListState({ status: "loading" });
    whiteboardRepository
      .listUserTemplates()
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useUserTemplates.list", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [whiteboardRepository, reloadToken]);

  const updateMetadata = useCallback(
    async (id: string, input: { title: string; description: string | null; category: string | null }) => {
      setBusyTemplateId(id);
      setActionError(null);
      try {
        await whiteboardRepository.updateTemplateMetadata(id, input);
        reload();
      } catch (error) {
        logDevError("useUserTemplates.updateMetadata", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyTemplateId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const duplicate = useCallback(
    async (id: string) => {
      setBusyTemplateId(id);
      setActionError(null);
      try {
        await whiteboardRepository.duplicateTemplate(id);
        reload();
      } catch (error) {
        logDevError("useUserTemplates.duplicate", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyTemplateId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const deletePermanently = useCallback(
    async (id: string) => {
      setBusyTemplateId(id);
      setActionError(null);
      try {
        await whiteboardRepository.deleteTemplatePermanently(id);
        reload();
      } catch (error) {
        logDevError("useUserTemplates.deletePermanently", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyTemplateId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const createFromTemplate = useCallback(
    async (templateId: string): Promise<Whiteboard | null> => {
      setBusyTemplateId(templateId);
      setActionError(null);
      try {
        return await whiteboardRepository.createWhiteboardFromTemplate(templateId);
      } catch (error) {
        logDevError("useUserTemplates.createFromTemplate", error);
        setActionError(toUserMessage(error));
        return null;
      } finally {
        setBusyTemplateId(null);
      }
    },
    [whiteboardRepository],
  );

  return {
    listState,
    reload,
    busyTemplateId,
    actionError,
    updateMetadata,
    duplicate,
    deletePermanently,
    createFromTemplate,
  };
}
