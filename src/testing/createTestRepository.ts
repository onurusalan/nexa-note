import { createTestDatabase } from "../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../repositories/pageRepository";

export interface TestRepository {
  repository: PageRepository;
  cleanup: () => Promise<void>;
}

/**
 * Real `PageRepository` backed by a temp on-disk SQLite database (via the
 * same `NodeSqliteDriver` used by the Phase 1A repository tests) — never
 * the user's real NexaNote database. Used for React integration tests that
 * should exercise genuine repository/SQL behavior rather than a stub.
 */
export async function createTestRepository(): Promise<TestRepository> {
  const db = await createTestDatabase();
  return { repository: createPageRepository(db.driver), cleanup: db.cleanup };
}
