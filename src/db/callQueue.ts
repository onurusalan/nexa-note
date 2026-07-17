/**
 * Serializes async operations so no two ever run concurrently: each
 * operation only starts once every previously-enqueued operation on the
 * same queue has settled (resolved or rejected), in strict call order
 * (FIFO). A rejection does not block the queue — subsequent operations
 * still run.
 *
 * Used by {@link ./tauriSqlDriver.TauriSqlDriver} to work around a real
 * `@tauri-apps/plugin-sql` behavior found during a Phase 1 runtime hotfix
 * investigation: the plugin's Rust side opens SQLite through a real sqlx
 * connection pool (default `max_connections` = 10) and independently
 * acquires a pooled connection for *each* `execute()`/`select()` IPC call
 * — there is no session affinity across calls. A manually-managed
 * multi-statement transaction (`BEGIN`, statement(s), `COMMIT` as separate
 * calls) requires every statement to land on the *same* physical
 * connection; without serialization, concurrent app activity can
 * interleave with a transaction and split its statements across different
 * pooled connections, producing `"cannot commit - no transaction is
 * active"`. See docs/ARCHITECTURE.md "Runtime Diagnostics" for the full
 * investigation, including why this was invisible to Node-based repository
 * tests (`NodeSqliteDriver` is inherently single-connection).
 */
export class CallQueue {
  private tail: Promise<unknown> = Promise.resolve();

  /** Runs `operation` only after every previously-enqueued operation on this queue has settled. */
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
