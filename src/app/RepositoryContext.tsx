import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getDb } from "../db/client";
import { createPageRepository, type PageRepository } from "../repositories/pageRepository";
import { logDevError, toUserMessage } from "../lib/errorMessages";

export type BootstrapState =
  | { status: "initializing" }
  | { status: "ready"; repository: PageRepository }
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
}

/**
 * Owns the application's database bootstrap lifecycle (initializing →
 * ready | failed) and provides the resulting {@link PageRepository} to the
 * component tree. This is the only place `getDb()` is called from UI code —
 * everything else consumes the repository through {@link usePageRepository}.
 */
export function RepositoryProvider({ children, repository }: RepositoryProviderProps) {
  const [state, setState] = useState<BootstrapState>(
    repository ? { status: "ready", repository } : { status: "initializing" },
  );

  useEffect(() => {
    if (repository) return; // test-injected repository: skip the real bootstrap entirely

    let cancelled = false;
    setState({ status: "initializing" });

    getDb()
      .then((driver) => {
        if (cancelled) return;
        setState({ status: "ready", repository: createPageRepository(driver) });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("bootstrap", error);
        setState({ status: "failed", message: toUserMessage(error) });
      });

    return () => {
      cancelled = true;
    };
  }, [repository]);

  return (
    <RepositoryContext.Provider value={state}>{children}</RepositoryContext.Provider>
  );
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
