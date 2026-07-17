/**
 * Storage-engine-agnostic SQL driver boundary.
 *
 * Production code talks to SQLite through the official Tauri SQL plugin,
 * which only functions inside a running Tauri webview (it communicates with
 * the Rust host over IPC). Repository and migration tests run under Node via
 * Vitest, where the Tauri IPC bridge does not exist.
 *
 * To let tests exercise *real* SQLite behavior (not a mock) while keeping
 * exactly one set of SQL statements for both runtime and tests, all SQL
 * access goes through this narrow interface. Two implementations exist:
 *
 * - {@link ../tauriSqlDriver.TauriSqlDriver} - wraps `@tauri-apps/plugin-sql` (production).
 * - {@link ../testing/nodeSqliteDriver.NodeSqliteDriver} - wraps Node's built-in
 *   `node:sqlite` (test-only, real SQLite, no Tauri runtime required).
 *
 * Every SQL statement executed through a `SqlDriver` must be a single
 * statement (no `;`-separated batches), since the two underlying engines
 * differ in multi-statement support. Migrations and repositories are written
 * accordingly.
 */
export interface SqlExecuteResult {
  rowsAffected: number;
  lastInsertId?: number | bigint;
}

export interface SqlDriver {
  /** Executes a single non-SELECT statement (DDL, INSERT/UPDATE/DELETE, PRAGMA, transaction control). */
  execute(sql: string, params?: unknown[]): Promise<SqlExecuteResult>;
  /** Executes a single SELECT (or PRAGMA that returns rows) and returns all result rows. */
  select<T = unknown>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Releases the underlying connection. Safe to call multiple times. */
  close(): Promise<void>;
}
