import Database from "@tauri-apps/plugin-sql";
import type { SqlDriver, SqlExecuteResult } from "./sqlDriver";

/**
 * Production {@link SqlDriver} backed by the official Tauri SQL plugin.
 *
 * `dbFileName` is a bare filename (e.g. `"nexanote.db"`), never an absolute
 * path: the Tauri SQL plugin resolves a relative `sqlite:<name>` connection
 * string against the OS application-data directory itself, so no
 * user-specific absolute path is ever hardcoded in application code.
 */
export class TauriSqlDriver implements SqlDriver {
  private constructor(private readonly db: Database) {}

  static async connect(dbFileName: string): Promise<TauriSqlDriver> {
    const db = await Database.load(`sqlite:${dbFileName}`);
    return new TauriSqlDriver(db);
  }

  async execute(sql: string, params: unknown[] = []): Promise<SqlExecuteResult> {
    const result = await this.db.execute(sql, params);
    return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId };
  }

  async select<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.select<T[]>(sql, params);
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}
