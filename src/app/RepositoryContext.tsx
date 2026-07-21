import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getDb } from "../db/client";
import { createTauriAtomicPageOperations } from "../db/atomicPageOperations";
import { createTauriVersionRecoveryOperations } from "../db/versionRecoveryOperations";
import { createPageRepository, type PageRepository } from "../repositories/pageRepository";
import {
  createAttachmentRepository,
  type AttachmentRepository,
} from "../repositories/attachmentRepository";
import { createVersionRepository, type VersionRepository } from "../repositories/versionRepository";
import { createRecoveryRepository, type RecoveryRepository } from "../repositories/recoveryRepository";
import { createBackupRepository, type BackupRepository } from "../repositories/backupRepository";
import {
  createTranscriptRepository,
  type TranscriptRepository,
} from "../repositories/transcriptRepository";
import {
  createWhiteboardRepository,
  type WhiteboardRepository,
} from "../repositories/whiteboardRepository";
import { createSearchRepository, type SearchRepository } from "../repositories/searchRepository";
import { withPageSearchIndexing, withWhiteboardSearchIndexing } from "../repositories/searchIndexing";
import { createStubAttachmentRepository } from "../testing/stubAttachmentRepository";
import { createStubVersionRepository } from "../testing/stubVersionRepository";
import { createStubRecoveryRepository } from "../testing/stubRecoveryRepository";
import { createStubBackupRepository } from "../testing/stubBackupRepository";
import { createStubTranscriptRepository } from "../testing/stubTranscriptRepository";
import { createStubWhiteboardRepository } from "../testing/stubWhiteboardRepository";
import { createStubSearchRepository } from "../testing/stubSearchRepository";
import { logDevError, toUserMessage } from "../lib/errorMessages";

export type BootstrapState =
  | { status: "initializing" }
  | {
      status: "ready";
      repository: PageRepository;
      attachmentRepository: AttachmentRepository;
      versionRepository: VersionRepository;
      recoveryRepository: RecoveryRepository;
      backupRepository: BackupRepository;
      transcriptRepository: TranscriptRepository;
      whiteboardRepository: WhiteboardRepository;
      searchRepository: SearchRepository;
    }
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
  /** Test-only escape hatch mirroring `attachmentRepository`, added Phase C. */
  versionRepository?: VersionRepository;
  /** Test-only escape hatch mirroring `attachmentRepository`, added Phase C. */
  recoveryRepository?: RecoveryRepository;
  /** Test-only escape hatch mirroring `attachmentRepository`, added Phase C. */
  backupRepository?: BackupRepository;
  /** Test-only escape hatch mirroring `attachmentRepository`, added for offline audio transcription. */
  transcriptRepository?: TranscriptRepository;
  /** Test-only escape hatch mirroring `attachmentRepository`, added for offline whiteboards. */
  whiteboardRepository?: WhiteboardRepository;
  /** Test-only escape hatch mirroring `attachmentRepository`, added Phase 14 (search foundation). */
  searchRepository?: SearchRepository;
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
  versionRepository,
  recoveryRepository,
  backupRepository,
  transcriptRepository,
  whiteboardRepository,
  searchRepository,
}: RepositoryProviderProps) {
  const [state, setState] = useState<BootstrapState>(
    repository
      ? {
          status: "ready",
          repository,
          attachmentRepository: attachmentRepository ?? createStubAttachmentRepository(),
          versionRepository: versionRepository ?? createStubVersionRepository(),
          recoveryRepository: recoveryRepository ?? createStubRecoveryRepository(),
          backupRepository: backupRepository ?? createStubBackupRepository(),
          transcriptRepository: transcriptRepository ?? createStubTranscriptRepository(),
          whiteboardRepository: whiteboardRepository ?? createStubWhiteboardRepository(),
          searchRepository: searchRepository ?? createStubSearchRepository(),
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
        const resolvedSearchRepository = searchRepository ?? createSearchRepository(driver);
        setState({
          status: "ready",
          repository:
            repository ??
            withPageSearchIndexing(
              createPageRepository(driver, createTauriAtomicPageOperations()),
              resolvedSearchRepository,
            ),
          attachmentRepository: attachmentRepository ?? createAttachmentRepository(driver),
          versionRepository:
            versionRepository ?? createVersionRepository(driver, createTauriVersionRecoveryOperations()),
          recoveryRepository:
            recoveryRepository ?? createRecoveryRepository(driver, createTauriVersionRecoveryOperations()),
          backupRepository: backupRepository ?? createBackupRepository(),
          transcriptRepository: transcriptRepository ?? createTranscriptRepository(),
          whiteboardRepository:
            whiteboardRepository ??
            withWhiteboardSearchIndexing(createWhiteboardRepository(driver), resolvedSearchRepository),
          searchRepository: resolvedSearchRepository,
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
  }, [
    repository,
    attachmentRepository,
    versionRepository,
    recoveryRepository,
    backupRepository,
    transcriptRepository,
    whiteboardRepository,
    searchRepository,
  ]);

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

/** The ready {@link VersionRepository} (Phase C). Same readiness contract as {@link usePageRepository}. */
export function useVersionRepository(): VersionRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useVersionRepository called before the repository was ready");
  }
  return state.versionRepository;
}

/** The ready {@link RecoveryRepository} (Phase C). Same readiness contract as {@link usePageRepository}. */
export function useRecoveryRepository(): RecoveryRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useRecoveryRepository called before the repository was ready");
  }
  return state.recoveryRepository;
}

/** The ready {@link BackupRepository} (Phase C). Same readiness contract as {@link usePageRepository}. */
export function useBackupRepository(): BackupRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useBackupRepository called before the repository was ready");
  }
  return state.backupRepository;
}

/** The ready {@link TranscriptRepository} (offline audio transcription). Same readiness contract as {@link usePageRepository}. */
export function useTranscriptRepository(): TranscriptRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useTranscriptRepository called before the repository was ready");
  }
  return state.transcriptRepository;
}

/** The ready {@link WhiteboardRepository} (offline whiteboards). Same readiness contract as {@link usePageRepository}. */
export function useWhiteboardRepository(): WhiteboardRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useWhiteboardRepository called before the repository was ready");
  }
  return state.whiteboardRepository;
}

/** The ready {@link SearchRepository} (Phase 14 — SQLite FTS5 search foundation). Same readiness contract as {@link usePageRepository}. */
export function useSearchRepository(): SearchRepository {
  const state = useBootstrapState();
  if (state.status !== "ready") {
    throw new Error("useSearchRepository called before the repository was ready");
  }
  return state.searchRepository;
}
