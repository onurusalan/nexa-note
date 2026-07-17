import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SqlDriver } from "../sqlDriver";
import { NodeSqliteDriver } from "./nodeSqliteDriver";
import { applySafetyPragmas } from "../pragmas";
import { runMigrations } from "../migrationRunner";
import { migrations } from "../migrations";

export interface TestDatabase {
  driver: SqlDriver;
  cleanup: () => Promise<void>;
}

/**
 * Creates a fresh, fully migrated SQLite database in a temporary directory
 * (never the user's real app data directory — see docs/TESTING_STRATEGY.md)
 * for a single test file/suite. Uses a real on-disk file rather than
 * `:memory:` so WAL mode is actually exercised, matching production.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const dir = mkdtempSync(join(tmpdir(), "nexanote-test-"));
  const filePath = join(dir, "test.db");
  const driver = new NodeSqliteDriver(filePath);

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
