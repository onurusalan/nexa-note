import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlExecuteResult } from "../sqlDriver";
import { CallQueue } from "../callQueue";

/**
 * Test-only {@link SqlDriver} backed by Node's built-in `node:sqlite`
 * (real SQLite, no Tauri runtime required). Used exclusively by Vitest
 * repository/migration tests so they exercise actual SQLite semantics
 * (foreign keys, transactions, recursive CTEs) rather than a mock.
 *
 * `node:sqlite` is still an experimental Node API as of this writing; it is
 * never imported from production application code, only from test files and
 * this test-support module.
 *
 * Every call is routed through a {@link CallQueue}, mirroring
 * `TauriSqlDriver` — this is a single, unshared connection (no pool, so no
 * cross-connection risk the way `TauriSqlDriver`'s comment describes), but
 * without serialization two overlapping `withTransaction` calls (e.g. two
 * concurrent `AtomicPageOperations.createPageWithContent` calls under test)
 * would still interleave their `BEGIN`/statement(s)/`COMMIT` on this one
 * connection and fail with "cannot start a transaction within a
 * transaction" — a real failure this driver hit once during Phase A test
 * development (see docs/PERSISTENCE_ARCHITECTURE.md).
 */
export class NodeSqliteDriver implements SqlDriver {
  private readonly db: DatabaseSync;
  private closed = false;
  private readonly queue = new CallQueue();

  constructor(filePath: string) {
    this.db = new DatabaseSync(filePath);
  }

  async execute(sql: string, params: unknown[] = []): Promise<SqlExecuteResult> {
    return this.queue.run(async () => {
      const statement = this.db.prepare(sql);
      const info = statement.run(...(params as never[]));
      return {
        rowsAffected: Number(info.changes),
        lastInsertId: info.lastInsertRowid,
      };
    });
  }

  async select<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.queue.run(async () => {
      const statement = this.db.prepare(sql);
      return statement.all(...(params as never[])) as T[];
    });
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }
}
