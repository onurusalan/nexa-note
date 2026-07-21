import Database from "better-sqlite3";
import type { SqlDriver, SqlExecuteResult } from "../sqlDriver";
import { CallQueue } from "../callQueue";

/**
 * Phase 14 — test-only {@link SqlDriver} backed by `better-sqlite3`
 * (real SQLite, compiled with FTS5). Used exclusively by search
 * repository/migration Vitest tests, which need genuine FTS5 behavior
 * (ranking, snippets, the `unicode61` tokenizer) that
 * `NodeSqliteDriver` cannot provide — Node's own built-in `node:sqlite`
 * is compiled *without* FTS5 (verified empirically: `CREATE VIRTUAL
 * TABLE ... USING fts5(...)` fails with "no such module: fts5" against
 * `node:sqlite` at the Node version this project currently targets).
 * See docs/SEARCH_FTS5_FOUNDATION.md "FTS5 capability verification"
 * for the full investigation, including why this app's *production*
 * database (via `sqlx-sqlite`/`tauri-plugin-sql`) is unaffected — it
 * shares its `libsqlite3-sys` build with `rusqlite`, confirmed to have
 * FTS5 compiled in.
 *
 * Every other repository's tests keep using `NodeSqliteDriver`
 * unchanged — this is a narrowly-scoped *third* `SqlDriver`
 * implementation for search tests specifically, not a replacement, and
 * not a second *production* database connection system (production
 * code never imports `better-sqlite3` — see `package.json`, a
 * `devDependency` only).
 *
 * Mirrors `NodeSqliteDriver`'s shape exactly, including the same
 * single-connection `CallQueue` serialization rationale.
 */
export class BetterSqliteDriver implements SqlDriver {
  private readonly db: Database.Database;
  private closed = false;
  private readonly queue = new CallQueue();

  constructor(filePath: string) {
    this.db = new Database(filePath);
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
      try {
        return statement.all(...(params as never[])) as T[];
      } catch (error) {
        // `better-sqlite3` is stricter than `node:sqlite` about which
        // statements it considers "return data" — a write-form PRAGMA
        // (e.g. `PRAGMA foreign_keys = ON`, used by
        // `applySafetyPragmas.ts` through this same `select()` method
        // for both drivers) throws here instead of just returning an
        // empty/trivial result set. Falling back to `.run()` and
        // reporting no rows matches what every real caller of such a
        // statement through `select()` already does (`applySafetyPragmas`
        // never reads the return value) without weakening `select()`'s
        // behavior for a real SELECT, which never hits this catch.
        if (error instanceof TypeError && error.message.includes("does not return data")) {
          statement.run(...(params as never[]));
          return [];
        }
        throw error;
      }
    });
  }

  async close(): Promise<void> {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }
}
