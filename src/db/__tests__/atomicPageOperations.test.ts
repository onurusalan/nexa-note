import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../testing/createTestDatabase";
import {
  createSqlDriverAtomicPageOperations,
  type AtomicPageOperations,
} from "../atomicPageOperations";
import {
  InvalidParentError,
  PageNotFoundError,
  ParentNotFoundError,
} from "../../domain/errors";

/**
 * Exercises the driver-backed fallback implementation of
 * {@link AtomicPageOperations} against real SQLite (via `NodeSqliteDriver` —
 * see `createTestDatabase`), covering the atomicity guarantees Phase A
 * introduced: a rejected multi-write operation must leave zero partial
 * rows, and a successful cascade must touch every descendant. This is the
 * same implementation `createPageRepository` falls back to by default, and
 * the one every other repository test in this codebase already exercises
 * indirectly through `createPage`/`restorePage` — these tests target the
 * boundary itself, including failure paths that are awkward to reach only
 * through the repository's public API.
 */
describe("createSqlDriverAtomicPageOperations", () => {
  let db: TestDatabase;
  let ops: AtomicPageOperations;

  beforeEach(async () => {
    db = await createTestDatabase();
    ops = createSqlDriverAtomicPageOperations(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  async function countRows(table: string): Promise<number> {
    const rows = await db.driver.select<{ count: number }>(`SELECT COUNT(*) as count FROM ${table}`);
    return rows[0]?.count ?? 0;
  }

  describe("createPageWithContent", () => {
    it("inserts both a pages row and a page_contents row", async () => {
      const page = await ops.createPageWithContent({ parentId: null, title: "Root", icon: null });
      expect(page.title).toBe("Root");
      expect(await countRows("page_contents")).toBe(1);
    });

    it("rejects a nonexistent parent and leaves no orphan rows", async () => {
      await expect(
        ops.createPageWithContent({ parentId: "00000000-0000-0000-0000-000000000000", title: "Orphan", icon: null }),
      ).rejects.toThrow(ParentNotFoundError);
      expect(await countRows("pages")).toBe(0);
      expect(await countRows("page_contents")).toBe(0);
    });

    it("rejects a trashed parent and leaves no orphan rows", async () => {
      const parent = await ops.createPageWithContent({ parentId: null, title: "Parent", icon: null });
      await db.driver.execute("UPDATE pages SET is_trashed = 1 WHERE id = ?", [parent.id]);

      await expect(
        ops.createPageWithContent({ parentId: parent.id, title: "Child", icon: null }),
      ).rejects.toThrow(InvalidParentError);
      expect(await countRows("pages")).toBe(1); // only the parent
      expect(await countRows("page_contents")).toBe(1);
    });

    it("assigns sequential sibling positions", async () => {
      const a = await ops.createPageWithContent({ parentId: null, title: "A", icon: null });
      const b = await ops.createPageWithContent({ parentId: null, title: "B", icon: null });
      expect(a.position).toBe(0);
      expect(b.position).toBe(1);
    });

    // Note: true concurrent-safety for `createPageWithContent` (two
    // in-flight IPC calls both reaching a multi-statement `BEGIN`/`COMMIT`
    // without interleaving) is guaranteed in production by the Rust
    // command holding a `Mutex<Connection>` for the *entire* transaction —
    // see `create_page_with_content` in `src-tauri/src/db.rs` and its
    // `mutex_serializes_concurrent_creates_without_corruption` test. This
    // driver-backed fallback intentionally does not attempt to replicate
    // that guarantee: `CallQueue` (used by both `TauriSqlDriver` and
    // `NodeSqliteDriver`) only serializes individual statements, not whole
    // transactions, so two overlapping `withTransaction` calls on a shared
    // connection can still interleave their `BEGIN` calls — which is
    // exactly why Phase A moved this operation off this path for
    // production use. See docs/PERSISTENCE_ARCHITECTURE.md.
  });

  describe("restorePageCascade", () => {
    async function trashCascade(pageId: string): Promise<void> {
      await db.driver.execute(
        `WITH RECURSIVE descendants(id) AS (
           SELECT id FROM pages WHERE id = ?
           UNION ALL
           SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
         )
         UPDATE pages SET is_trashed = 1, trashed_at = ? WHERE id IN (SELECT id FROM descendants)`,
        [pageId, new Date().toISOString()],
      );
    }

    it("restores an entire trashed subtree", async () => {
      const parent = await ops.createPageWithContent({ parentId: null, title: "Parent", icon: null });
      const child = await ops.createPageWithContent({ parentId: parent.id, title: "Child", icon: null });
      const grandchild = await ops.createPageWithContent({
        parentId: child.id,
        title: "Grandchild",
        icon: null,
      });

      await trashCascade(parent.id);
      const restored = await ops.restorePageCascade(parent.id);
      expect(restored.is_trashed).toBe(0);

      const rows = await db.driver.select<{ is_trashed: number }>(
        "SELECT is_trashed FROM pages WHERE id IN (?, ?)",
        [child.id, grandchild.id],
      );
      expect(rows.every((row) => row.is_trashed === 0)).toBe(true);
    });

    it("falls back to root when the original parent is still trashed", async () => {
      const parent = await ops.createPageWithContent({ parentId: null, title: "Parent", icon: null });
      const child = await ops.createPageWithContent({ parentId: parent.id, title: "Child", icon: null });
      await trashCascade(parent.id); // trashes both together; only child is restored below

      const restored = await ops.restorePageCascade(child.id);
      expect(restored.parent_id).toBeNull();
      expect(restored.is_trashed).toBe(0);
    });

    it("is idempotent for an already-active page", async () => {
      const page = await ops.createPageWithContent({ parentId: null, title: "Active", icon: null });
      const restored = await ops.restorePageCascade(page.id);
      expect(restored).toEqual(page);
    });

    it("rejects an unknown page id", async () => {
      await expect(
        ops.restorePageCascade("00000000-0000-0000-0000-000000000000"),
      ).rejects.toThrow(PageNotFoundError);
    });
  });

  it("database integrity check passes after a sequence of create/trash/restore operations", async () => {
    const a = await ops.createPageWithContent({ parentId: null, title: "A", icon: null });
    await ops.createPageWithContent({ parentId: a.id, title: "B", icon: null });
    await db.driver.execute(
      "UPDATE pages SET is_trashed = 1, trashed_at = ? WHERE id = ?",
      [new Date().toISOString(), a.id],
    );
    await ops.restorePageCascade(a.id);

    const integrity = await db.driver.select<{ integrity_check: string }>("PRAGMA integrity_check");
    expect(integrity[0]?.integrity_check).toBe("ok");

    const fkViolations = await db.driver.select("PRAGMA foreign_key_check");
    expect(fkViolations).toHaveLength(0);
  });
});
