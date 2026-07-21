import type { SqlDriver } from "./sqlDriver";
import type { Migration } from "./migrations/types";
import { withTransaction } from "./transaction";
import { MigrationError } from "./migrationError";

interface SchemaMigrationRow {
  version: number;
}

/**
 * `schema_migrations` is created here by the runner itself (idempotent
 * `CREATE TABLE IF NOT EXISTS`), not by migration 0001. The runner has to
 * query which migrations are already applied *before* it can decide whether
 * to run migration 0001 at all, so the tracking table can't be owned by a
 * migration without a chicken-and-egg bootstrap step anyway. This is a
 * deliberate, documented deviation from the earlier design note in
 * docs/DATABASE_SCHEMA.md (updated alongside this implementation), and is a
 * common pattern for hand-rolled migration runners.
 */
async function ensureMigrationsTable(driver: SqlDriver): Promise<void> {
  await driver.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`,
  );
}

function assertUniqueVersions(migrations: readonly Migration[]): void {
  const seen = new Set<number>();
  for (const migration of migrations) {
    if (seen.has(migration.version)) {
      throw new MigrationError(
        `Duplicate migration version ${migration.version} (${migration.name})`,
      );
    }
    seen.add(migration.version);
  }
}

/**
 * Applies every migration in `migrations` that has not already been
 * recorded in `schema_migrations`, in ascending version order, each inside
 * its own transaction. Safe to call on every app startup: already-applied
 * migrations are skipped (idempotent at the runner level), and a failure in
 * any single migration throws a {@link MigrationError} rather than being
 * silently ignored, leaving `schema_migrations` reflecting only what
 * actually committed.
 */
export async function runMigrations(
  driver: SqlDriver,
  migrations: readonly Migration[] = [],
): Promise<void> {
  assertUniqueVersions(migrations);
  await ensureMigrationsTable(driver);

  const appliedRows = await driver.select<SchemaMigrationRow>(
    "SELECT version FROM schema_migrations",
  );
  const appliedVersions = new Set(appliedRows.map((row) => row.version));

  const pending = [...migrations]
    .filter((migration) => !appliedVersions.has(migration.version))
    .sort((a, b) => a.version - b.version);

  for (const migration of pending) {
    try {
      await withTransaction(driver, async () => {
        if (typeof migration.up === "function") {
          await migration.up(driver);
        } else {
          for (const statement of migration.up) {
            await driver.execute(statement);
          }
        }
        await driver.execute(
          "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
          [migration.version, migration.name, new Date().toISOString()],
        );
      });
      console.info(
        `[nexanote:migrations] applied migration ${migration.version}_${migration.name}`,
      );
    } catch (error) {
      throw new MigrationError(
        `Migration ${migration.version}_${migration.name} failed`,
        { cause: error },
      );
    }
  }
}
