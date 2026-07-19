import { useCallback, useEffect, useState } from "react";
import { useWhiteboardRepository } from "../app/RepositoryContext";
import { logDevError, toUserMessage } from "../lib/errorMessages";
import type { Whiteboard } from "../domain/whiteboard";

export type WhiteboardListState =
  | { status: "loading" }
  | { status: "success"; data: Whiteboard[] }
  | { status: "error"; message: string };

export interface UseWhiteboardsResult {
  listState: WhiteboardListState;
  favoritesState: WhiteboardListState;
  trashState: WhiteboardListState;
  reload: () => void;
  isCreating: boolean;
  createError: string | null;
  createWhiteboard: (title?: string, sceneJson?: string) => Promise<Whiteboard | null>;
  busyWhiteboardId: string | null;
  actionError: string | null;
  toggleFavorite: (id: string, isFavorite: boolean) => Promise<void>;
  moveToTrash: (id: string) => Promise<void>;
  restoreFromTrash: (id: string) => Promise<void>;
  deletePermanently: (id: string) => Promise<void>;
}

/** Owns the Whiteboards home view's data: list, favorites, trash, create, favorite-toggle, trash/restore/delete. */
export function useWhiteboards(): UseWhiteboardsResult {
  const whiteboardRepository = useWhiteboardRepository();
  const [listState, setListState] = useState<WhiteboardListState>({ status: "loading" });
  const [favoritesState, setFavoritesState] = useState<WhiteboardListState>({ status: "loading" });
  const [trashState, setTrashState] = useState<WhiteboardListState>({ status: "loading" });
  const [reloadToken, setReloadToken] = useState(0);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [busyWhiteboardId, setBusyWhiteboardId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reload = useCallback(() => setReloadToken((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setListState({ status: "loading" });
    setFavoritesState({ status: "loading" });
    setTrashState({ status: "loading" });
    whiteboardRepository
      .listWhiteboards()
      .then((data) => {
        if (!cancelled) setListState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useWhiteboards.list", error);
        setListState({ status: "error", message: toUserMessage(error) });
      });
    whiteboardRepository
      .listFavoriteWhiteboards()
      .then((data) => {
        if (!cancelled) setFavoritesState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useWhiteboards.favorites", error);
        setFavoritesState({ status: "error", message: toUserMessage(error) });
      });
    whiteboardRepository
      .listTrashedWhiteboards()
      .then((data) => {
        if (!cancelled) setTrashState({ status: "success", data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("useWhiteboards.trash", error);
        setTrashState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [whiteboardRepository, reloadToken]);

  const createWhiteboard = useCallback(async (title?: string, sceneJson?: string): Promise<Whiteboard | null> => {
    setIsCreating(true);
    setCreateError(null);
    try {
      const board = await whiteboardRepository.createWhiteboard(title, sceneJson);
      reload();
      return board;
    } catch (error) {
      logDevError("useWhiteboards.create", error);
      setCreateError(toUserMessage(error));
      return null;
    } finally {
      setIsCreating(false);
    }
  }, [whiteboardRepository, reload]);

  const toggleFavorite = useCallback(
    async (id: string, isFavorite: boolean) => {
      setBusyWhiteboardId(id);
      setActionError(null);
      try {
        await whiteboardRepository.setFavorite(id, isFavorite);
        reload();
      } catch (error) {
        logDevError("useWhiteboards.toggleFavorite", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyWhiteboardId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const moveToTrash = useCallback(
    async (id: string) => {
      setBusyWhiteboardId(id);
      setActionError(null);
      try {
        await whiteboardRepository.moveToTrash(id);
        reload();
      } catch (error) {
        logDevError("useWhiteboards.moveToTrash", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyWhiteboardId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const restoreFromTrash = useCallback(
    async (id: string) => {
      setBusyWhiteboardId(id);
      setActionError(null);
      try {
        await whiteboardRepository.restoreFromTrash(id);
        reload();
      } catch (error) {
        logDevError("useWhiteboards.restoreFromTrash", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyWhiteboardId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  const deletePermanently = useCallback(
    async (id: string) => {
      setBusyWhiteboardId(id);
      setActionError(null);
      try {
        await whiteboardRepository.deletePermanently(id);
        reload();
      } catch (error) {
        logDevError("useWhiteboards.deletePermanently", error);
        setActionError(toUserMessage(error));
      } finally {
        setBusyWhiteboardId(null);
      }
    },
    [whiteboardRepository, reload],
  );

  return {
    listState,
    favoritesState,
    trashState,
    reload,
    isCreating,
    createError,
    createWhiteboard,
    busyWhiteboardId,
    actionError,
    toggleFavorite,
    moveToTrash,
    restoreFromTrash,
    deletePermanently,
  };
}
