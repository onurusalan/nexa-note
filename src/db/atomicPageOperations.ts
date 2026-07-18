import { invoke } from "@tauri-apps/api/core";
import type { SqlDriver } from "./sqlDriver";
import { withTransaction } from "./transaction";
import { generateId, nowIso } from "../domain/common";
import {
  DatabaseError,
  InvalidParentError,
  PageNotFoundError,
  ParentNotFoundError,
} from "../domain/errors";
import {
  EMPTY_PAGE_CONTENT_JSON,
  PAGE_CONTENT_SCHEMA_VERSION,
  pageRowSchema,
  type PageRow,
} from "../domain/page";

export interface CreatePageWithContentInput {
  parentId: string | null;
  title: string;
  icon: string | null;
}

/**
 * Narrow transactional boundary for the two page mutations that must write
 * more than one row atomically:
 *
 * - page creation (`pages` + `page_contents`)
 * - cascading Trash restore (an optional reparent `UPDATE` plus a cascade
 *   `UPDATE` over the whole trashed subtree)
 *
 * `src/db/transaction.ts`'s `withTransaction` wraps `BEGIN`/statements/
 * `COMMIT` as separate `@tauri-apps/plugin-sql` IPC calls, which has no
 * structural guarantee of landing on the same pooled sqlx connection (see
 * docs/PERSISTENCE_ARCHITECTURE.md). These two operations are the ones in
 * `PageRepository` where that gap could actually leave inconsistent
 * multi-table state, so they go through this boundary instead. Every other
 * `PageRepository` write is a single statement and stays on the existing
 * `withTransaction`/SQL-plugin path — see the inventory in
 * docs/PERSISTENCE_ARCHITECTURE.md for the full reasoning per operation.
 */
export interface AtomicPageOperations {
  createPageWithContent(input: CreatePageWithContentInput): Promise<PageRow>;
  restorePageCascade(pageId: string): Promise<PageRow>;
}

function parsePageRow(row: unknown): PageRow {
  const result = pageRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page row returned by the database", {
      cause: result.error,
    });
  }
  return result.data;
}

/** Maps the plain string error codes returned by the Rust commands in `src-tauri/src/db.rs` onto the same domain error types the SQL-plugin path throws, so callers never need to know which transport served a given request. */
function mapAtomicCommandError(
  code: unknown,
  context: { parentId?: string | null; pageId?: string },
): never {
  if (code === "parent_not_found") {
    throw new ParentNotFoundError(context.parentId ?? "unknown");
  }
  if (code === "invalid_parent_trashed") {
    throw new InvalidParentError(
      context.parentId ?? "unknown",
      "cannot create a page under a trashed parent",
    );
  }
  if (code === "page_not_found") {
    throw new PageNotFoundError(context.pageId ?? "unknown");
  }
  throw new DatabaseError(
    typeof code === "string" ? code : "Unexpected database error",
    { cause: code },
  );
}

/**
 * Production implementation: invokes the dedicated Rust transactional
 * commands, which run entirely inside a single `rusqlite::Transaction` on a
 * connection held outside the SQL plugin's pool — see `src-tauri/src/db.rs`.
 */
export function createTauriAtomicPageOperations(): AtomicPageOperations {
  return {
    async createPageWithContent(input) {
      try {
        const row = await invoke<unknown>("create_page_with_content", {
          input: { parentId: input.parentId, title: input.title, icon: input.icon },
        });
        return parsePageRow(row);
      } catch (error) {
        mapAtomicCommandError(error, { parentId: input.parentId });
      }
    },
    async restorePageCascade(pageId) {
      try {
        const row = await invoke<unknown>("restore_page_cascade", { pageId });
        return parsePageRow(row);
      } catch (error) {
        mapAtomicCommandError(error, { pageId });
      }
    },
  };
}

async function fetchPageRow(driver: SqlDriver, id: string): Promise<PageRow | undefined> {
  const rows = await driver.select<unknown>("SELECT * FROM pages WHERE id = ?", [id]);
  const row = rows[0];
  return row === undefined ? undefined : parsePageRow(row);
}

async function nextSiblingPosition(driver: SqlDriver, parentId: string | null): Promise<number> {
  const rows = await driver.select<{ next_position: number }>(
    "SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM pages WHERE parent_id IS ?",
    [parentId],
  );
  return rows[0]?.next_position ?? 0;
}

/** Mirrors `pageRepository.ts`'s `DESCENDANTS_CTE` (kept private to that file; duplicated here rather than shared, since the two modules are meant to stay independently testable). */
const DESCENDANTS_CTE = `WITH RECURSIVE descendants(id) AS (
  SELECT id FROM pages WHERE id = ?
  UNION ALL
  SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
)`;

/**
 * Fallback implementation used wherever no real Tauri runtime is available
 * (every Vitest repository test, the Node-backed test harness used by
 * Playwright's React integration tests) and as `createPageRepository`'s
 * default so existing callers that only pass a driver keep working
 * unchanged. Reproduces the exact same statements `createPageImpl`/
 * `restorePageImpl` used before Phase A, still wrapped in
 * `withTransaction` — real SQLite semantics under Vitest's
 * `NodeSqliteDriver` (a single, unshared connection with no pooling), so
 * the pool-affinity gap this module exists to close for production simply
 * does not apply here.
 */
export function createSqlDriverAtomicPageOperations(driver: SqlDriver): AtomicPageOperations {
  return {
    createPageWithContent(input) {
      return withTransaction(driver, async () => {
        if (input.parentId !== null) {
          const parentRow = await fetchPageRow(driver, input.parentId);
          if (!parentRow) throw new ParentNotFoundError(input.parentId);
          if (parentRow.is_trashed === 1) {
            throw new InvalidParentError(
              input.parentId,
              "cannot create a page under a trashed parent",
            );
          }
        }

        const id = generateId();
        const now = nowIso();
        const position = await nextSiblingPosition(driver, input.parentId);

        await driver.execute(
          `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
          [id, input.parentId, input.title, input.icon, position, now, now],
        );
        await driver.execute(
          `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
           VALUES (?, ?, ?, '', ?)`,
          [id, PAGE_CONTENT_SCHEMA_VERSION, EMPTY_PAGE_CONTENT_JSON, now],
        );

        const row = await fetchPageRow(driver, id);
        if (!row) throw new DatabaseError("Page not found immediately after creation");
        return row;
      });
    },
    restorePageCascade(pageId) {
      return withTransaction(driver, async () => {
        const page = await fetchPageRow(driver, pageId);
        if (!page) throw new PageNotFoundError(pageId);
        if (page.is_trashed === 0) return page; // already active: idempotent no-op

        let targetParentId = page.parent_id;
        if (targetParentId !== null) {
          const parentRow = await fetchPageRow(driver, targetParentId);
          if (!parentRow || parentRow.is_trashed === 1) {
            targetParentId = null;
          }
        }

        const now = nowIso();
        if (targetParentId !== page.parent_id) {
          await driver.execute("UPDATE pages SET parent_id = ? WHERE id = ?", [
            targetParentId,
            pageId,
          ]);
        }
        await driver.execute(
          `${DESCENDANTS_CTE} UPDATE pages SET is_trashed = 0, trashed_at = NULL, updated_at = ?
           WHERE id IN (SELECT id FROM descendants)`,
          [pageId, now],
        );

        const row = await fetchPageRow(driver, pageId);
        if (!row) throw new PageNotFoundError(pageId);
        return row;
      });
    },
  };
}
