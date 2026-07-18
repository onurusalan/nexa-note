import type { SqlDriver } from "../db/sqlDriver";
import {
  createSqlDriverVersionRecoveryOperations,
  type CreateManualVersionInput,
  type RestoreResult,
  type SavePageContentVersionedInput,
  type SavePageContentVersionedResult,
  type VersionRecoveryOperations,
} from "../db/versionRecoveryOperations";
import { AppError, DatabaseError } from "../domain/errors";
import { pageVersionRowSchema, rowToPageVersion, type PageVersion } from "../domain/version";

export interface VersionRepository {
  /** Newest first. */
  listVersions(pageId: string): Promise<PageVersion[]>;
  savePageContentVersioned(
    input: SavePageContentVersionedInput,
  ): Promise<SavePageContentVersionedResult>;
  createManualVersion(input: CreateManualVersionInput): Promise<PageVersion>;
  restorePageVersion(pageId: string, versionId: string): Promise<RestoreResult>;
}

function parseVersionRow(row: unknown): PageVersion {
  const result = pageVersionRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page_versions row returned by the database", {
      cause: result.error,
    });
  }
  return rowToPageVersion(result.data);
}

async function listVersionsImpl(driver: SqlDriver, pageId: string): Promise<PageVersion[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM page_versions WHERE page_id = ? ORDER BY created_at DESC, id DESC",
    [pageId],
  );
  return rows.map(parseVersionRow);
}

async function withErrorWrapping<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new DatabaseError("Unexpected database error", { cause: error });
  }
}

/**
 * Mirrors `createPageRepository` (`src/repositories/pageRepository.ts`):
 * `atomicOps` defaults to a driver-backed fallback safe for every test
 * that only passes a driver; production code (`RepositoryContext.tsx`)
 * passes a real `createTauriVersionRecoveryOperations()`.
 */
export function createVersionRepository(
  driver: SqlDriver,
  atomicOps: VersionRecoveryOperations = createSqlDriverVersionRecoveryOperations(driver),
): VersionRepository {
  return {
    listVersions: (pageId) => withErrorWrapping(() => listVersionsImpl(driver, pageId)),
    savePageContentVersioned: (input) =>
      withErrorWrapping(() => atomicOps.savePageContentVersioned(input)),
    createManualVersion: (input) => withErrorWrapping(() => atomicOps.createManualVersion(input)),
    restorePageVersion: (pageId, versionId) =>
      withErrorWrapping(() => atomicOps.restorePageVersion(pageId, versionId)),
  };
}
