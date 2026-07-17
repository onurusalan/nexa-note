import type { SqlDriver } from "./sqlDriver";
import { TauriSqlDriver } from "./tauriSqlDriver";
import { applySafetyPragmas } from "./pragmas";
import { runMigrations } from "./migrationRunner";
import { migrations } from "./migrations";

/**
 * Stable database filename. The Tauri SQL plugin resolves this relative to
 * the OS application-data directory (see docs/FILE_STORAGE.md) — the
 * repository never constructs or stores an absolute, user-specific path.
 */
export const DATABASE_FILE_NAME = "nexanote.db";

let dbPromise: Promise<SqlDriver> | null = null;

async function initialize(): Promise<SqlDriver> {
  const driver = await TauriSqlDriver.connect(DATABASE_FILE_NAME);
  await applySafetyPragmas(driver);
  await runMigrations(driver, migrations);
  return driver;
}

/**
 * Returns the app's single SQLite connection, opening it and running
 * pending migrations on first call. Subsequent calls reuse the same
 * connection/initialization promise (safe to call from multiple places
 * during startup without triggering duplicate migration runs).
 *
 * Throws (does not swallow) if the connection can't be opened or a
 * migration fails — callers are expected to surface this as an
 * unrecoverable startup error rather than proceed with a half-initialized
 * database.
 */
export function getDb(): Promise<SqlDriver> {
  if (!dbPromise) {
    dbPromise = initialize().catch((error) => {
      // Allow a subsequent call to retry initialization instead of being
      // permanently stuck on a rejected promise.
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}
