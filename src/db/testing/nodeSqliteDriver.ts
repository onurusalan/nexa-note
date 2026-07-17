import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlExecuteResult } from "../sqlDriver";

/**
 * Test-only {@link SqlDriver} backed by Node's built-in `node:sqlite`
 * (real SQLite, no Tauri runtime required). Used exclusively by Vitest
 * repository/migration tests so they exercise actual SQLite semantics
 * (foreign keys, transactions, recursive CTEs) rather than a mock.
 *
 * `node:sqlite` is still an experimental Node API as of this writing; it is
 * never imported from production application code, only from test files and
 * this test-support module.
 */
export class NodeSqliteDriver implements SqlDriver {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(filePath: string) {
    this.db = new DatabaseSync(filePath);
  }

  async execute(sql: string, params: unknown[] = []): Promise<SqlExecuteResult> {
    const statement = this.db.prepare(sql);
    const info = statement.run(...(params as never[]));
    return {
      rowsAffected: Number(info.changes),
      lastInsertId: info.lastInsertRowid,
    };
  }

  async select<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    const statement = this.db.prepare(sql);
    return statement.all(...(params as never[])) as T[];
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }
}
