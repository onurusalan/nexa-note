import type { SqlDriver } from "./sqlDriver";

/**
 * Applies the SQLite safety settings required by docs/SECURITY.md and
 * docs/ARCHITECTURE.md on a freshly opened connection:
 *
 * - `foreign_keys = ON` — required every connection, per-connection setting
 *   in SQLite (not persisted in the database file), so cascade behavior
 *   (e.g. deleting a page cascading to `page_contents`) is actually
 *   enforced rather than merely documented.
 * - `journal_mode = WAL` — better durability/concurrency for a
 *   single-process desktop app. Not supported for `:memory:` databases;
 *   callers using an in-memory test database should skip this pragma (see
 *   {@link applySafetyPragmas}'s `skipWal` option).
 * - `busy_timeout` — waits instead of immediately failing with
 *   `SQLITE_BUSY` if the connection is momentarily locked by an internal
 *   background operation (e.g. a WAL checkpoint).
 */
export const BUSY_TIMEOUT_MS = 5000;

export async function applySafetyPragmas(
  driver: SqlDriver,
  options: { skipWal?: boolean } = {},
): Promise<void> {
  await driver.select("PRAGMA foreign_keys = ON");
  if (!options.skipWal) {
    await driver.select("PRAGMA journal_mode = WAL");
  }
  await driver.select(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
}
