import { createTestDatabase } from "../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../repositories/pageRepository";
import { createVersionRepository, type VersionRepository } from "../repositories/versionRepository";
import { createRecoveryRepository, type RecoveryRepository } from "../repositories/recoveryRepository";

export interface TestRepository {
  repository: PageRepository;
  versionRepository: VersionRepository;
  recoveryRepository: RecoveryRepository;
  cleanup: () => Promise<void>;
}

/**
 * Real repositories backed by a temp on-disk SQLite database (via the
 * same `NodeSqliteDriver` used by the Phase 1A repository tests) — never
 * the user's real NexaNote database. Used for React integration tests that
 * should exercise genuine repository/SQL behavior rather than a stub.
 */
export async function createTestRepository(): Promise<TestRepository> {
  const db = await createTestDatabase();
  return {
    repository: createPageRepository(db.driver),
    versionRepository: createVersionRepository(db.driver),
    recoveryRepository: createRecoveryRepository(db.driver),
    cleanup: db.cleanup,
  };
}
