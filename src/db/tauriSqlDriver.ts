import Database from "@tauri-apps/plugin-sql";
import type { SqlDriver, SqlExecuteResult } from "./sqlDriver";
import { CallQueue } from "./callQueue";

/**
 * Production {@link SqlDriver} backed by the official Tauri SQL plugin.
 *
 * `dbFileName` is a bare filename (e.g. `"nexanote.db"`), never an absolute
 * path: the Tauri SQL plugin resolves a relative `sqlite:<name>` connection
 * string against the OS application-data directory itself, so no
 * user-specific absolute path is ever hardcoded in application code.
 *
 * Every `execute()`/`select()` call is routed through a single
 * {@link CallQueue} so calls are strictly serialized — see that module's
 * doc comment for why this matters (a real `@tauri-apps/plugin-sql`
 * connection-pooling behavior that broke manually-managed transactions
 * under concurrent app activity; found during a Phase 1 runtime hotfix
 * investigation, documented in docs/ARCHITECTURE.md "Runtime
 * Diagnostics").
 */
export class TauriSqlDriver implements SqlDriver {
  private constructor(private readonly db: Database) {}

  private readonly queue = new CallQueue();

  static async connect(dbFileName: string): Promise<TauriSqlDriver> {
    const db = await Database.load(`sqlite:${dbFileName}`);
    return new TauriSqlDriver(db);
  }

  async execute(sql: string, params: unknown[] = []): Promise<SqlExecuteResult> {
    return this.queue.run(async () => {
      const result = await this.db.execute(sql, params);
      return { rowsAffected: result.rowsAffected, lastInsertId: result.lastInsertId };
    });
  }

  async select<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.queue.run(() => this.db.select<T[]>(sql, params));
  }

  async close(): Promise<void> {
    await this.queue.run(() => this.db.close());
  }
}
