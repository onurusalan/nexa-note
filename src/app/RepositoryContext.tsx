import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getDb } from "../db/client";
import { createTauriAtomicPageOperations } from "../db/atomicPageOperations";
import { createPageRepository, type PageRepository } from "../repositories/pageRepository";
import {
  createAttachmentRepository,
  type AttachmentRepository,
} from "../repositories/attachmentRepository";
import { createStubAttachmentRepository } from "../testing/stubAttachmentRepository";
import { logDevError, toUserMessage } from "../lib/errorMessages";

export type BootstrapState =
  | { status: "initializing" }
  | { status: "ready"; repository: PageRepository; attachmentRepository: AttachmentRepository }
  | { status: "failed"; message: string };

const RepositoryContext = createContext<BootstrapState | null>(null);

export interface RepositoryProviderProps {
  children: ReactNode;
  /**
   * Test-only escape hatch: inject an already-constructed repository (e.g.
   * one backed by the Node test SQLite driver from
   * `src/db/testing/createTestDatabase.ts`) instead of running the real
   * Tauri database bootstrap. When provided, `getDb()` is never called, so
   * tests never open the user's real database. Production code never
   * passes this prop.
   */
  repository?: PageRepository;
  /**
   * Test-only escape hatch for the attachment repository, mirroring
   * `repository` above. When `repository` is provided without this, a
   * throwing stub is used instead (see `stubAttachmentRepository.ts`) —
   * every pre-Phase-2C1 test that only passes `repository` keeps working
   * unchanged, since none of them call `useAttachmentRepository()`.
   */
  attachmentRepository?: AttachmentRepository;
}

/**
 * Owns the application's database bootstrap lifecycle (initializing →
 * ready | failed) and provides the resulting {@link PageRepository} and
 * {@link AttachmentRepository} (added Phase 2C1 — same underlying SQLite
 * connection) to the component tree. This is the only place `getDb()` is
 * called from UI code — everything else consumes a repository through
 * {@link usePageRepository}/{@link useAttachmentRepository}.
 */
export function RepositoryProvider({
  children,
  repository,
  attachmentRepository,
}: RepositoryProviderProps) {
  const [state, setState] = useState<BootstrapState>(
    repository
      ? {
          status: "ready",
          repository,
          attachmentRepository: attachmentRepository ?? createStubAttachmentRepository(),
        }
      : { status: "initializing" },
  );

  useEffect(() => {
    if (repository) return; // test-injected repository: skip the real bootstrap entirely

    let cancelled = false;
    setState({ status: "initializing" });

    getDb()
      .then((driver) => {
        if (cancelled) return;
        setState({
          status: "ready",
          repository: repository ?? createPageRepository(driver, createTauriAtomicPageOperations()),
          attachmentRepository: attachmentRepository ?? createAttachmentRepository(driver),
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("bootstrap", error);
        setState({ status: "failed", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository, attachmentRepository]);

  return <RepositoryContext.Provider value={state}>{children}</RepositoryContext.Provider>;
}

/** Raw bootstrap state, for the bootstrap gate itself (`AppBootstrap`). */
export function useBootstrapState(): BootstrapState {
  const state = useContext(RepositoryContext);
  if (!state) {
    throw new Error("useBootstrapState must be used within a RepositoryProvider");
  }
  return state;
}

/**
 * The ready {@link PageRepository}. Must only be called from within
 * `AppBootstrap`'s "ready" branch — every data-loading hook in `src/hooks`
 * relies on that invariant instead of re-checking bootstrap status itself,
 * so the UI never queries pages before the repository is ready.
 */
export function usePageRepository(): PageRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("usePageRepository called before the repository was ready");
  }
  return state.repository;
}

/** The ready {@link AttachmentRepository} (Phase 2C1). Same readiness contract as {@link usePageRepository}. */
export function useAttachmentRepository(): AttachmentRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useAttachmentRepository called before the repository was ready");
  }
  return state.attachmentRepository;
}
