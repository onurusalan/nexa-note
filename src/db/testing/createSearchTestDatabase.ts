import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SqlDriver } from "../sqlDriver";
import { BetterSqliteDriver } from "./betterSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

export interface TestDatabase {
  driver: SqlDriver;
  cleanup: () => Promise<void>;
}

/**
 * The exact same shape as `createTestDatabase.ts` (fresh, fully
 * migrated, temp-directory SQLite database — never the user's real
 * app data directory), but backed by {@link BetterSqliteDriver}
 * instead of `NodeSqliteDriver`, since search repository tests need
 * real FTS5 support `node:sqlite` doesn't have — see
 * `betterSqliteDriver.ts`'s doc comment. Every non-search repository
 * test keeps using `createTestDatabase.ts` unchanged.
 */
export async function createSearchTestDatabase(): Promise<TestDatabase> {
  const dir = mkdtempSync(join(tmpdir(), "nexanote-search-test-"));
  const filePath = join(dir, "test.db");
  const driver = new BetterSqliteDriver(filePath);

  await applySafetyPragmas(driver);
  await runMigrations(driver, migrations);

  return {
    driver,
    cleanup: async () => {
      await driver.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
