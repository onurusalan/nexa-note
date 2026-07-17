import type { SqlDriver } from "./sqlDriver";

/**
 * Runs `fn` inside a SQLite transaction on the given driver's single
 * connection. Commits on success, rolls back and rethrows on failure.
 *
 * Both driver implementations use a single, unshared connection, so plain
 * `BEGIN` / `COMMIT` / `ROLLBACK` statements are safe here (no connection
 * pooling to worry about).
 */
export async function withTransaction<T>(
  driver: SqlDriver,
  fn: () => Promise<T>,
): Promise<T> {
  await driver.execute("BEGIN");
  try {
    const result = await fn();
    await driver.execute("COMMIT");
    return result;
  } catch (error) {
    try {
      await driver.execute("ROLLBACK");
    } catch {
      // Rolling back a connection that already errored out of its
      // transaction is a no-op in practice; the original error is what
      // matters and is rethrown below.
    }
    throw error;
  }
}
