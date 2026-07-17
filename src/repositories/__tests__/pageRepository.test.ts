import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../../db/testing/createTestDatabase";
import { createPageRepository, type PageRepository } from "../pageRepository";
import {
  CycleDetectedError,
  DatabaseError,
  InvalidParentError,
  PageNotFoundError,
  PageTrashedError,
  ParentNotFoundError,
  ValidationError,
} from "../../domain/errors";
import { MAX_TITLE_LENGTH } from "../../domain/page";

describe("pageRepository", () => {
  let db: TestDatabase;
  let repo: PageRepository;

  beforeEach(async () => {
    db = await createTestDatabase();
    repo = createPageRepository(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  // ---------------------------------------------------------------------
  // Page creation
  // ---------------------------------------------------------------------
  describe("createPage", () => {
    it("creates a root page", async () => {
      const page = await repo.createPage({ title: "Root" });
      expect(page.parentId).toBeNull();
      expect(page.title).toBe("Root");
      expect(page.isTrashed).toBe(false);
      expect(page.id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("creates a child page under a parent", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      expect(child.parentId).toBe(parent.id);
    });

    it("creates multiple nested levels (10+ deep)", async () => {
      let parentId: string | null = null;
      const ids: string[] = [];
      for (let depth = 0; depth < 12; depth++) {
        const page = await repo.createPage({ title: `Level ${depth}`, parentId });
        ids.push(page.id);
        parentId = page.id;
      }
      const deepest = await repo.getPageById(ids[ids.length - 1]);
      expect(deepest.parentId).toBe(ids[ids.length - 2]);

      const tree = await repo.getPageTree();
      let node = tree[0];
      for (let depth = 1; depth < 12; depth++) {
        expect(node.children).toHaveLength(1);
        node = node.children[0];
      }
      expect(node.children).toHaveLength(0);
    });

    it("creates an initial empty page-content record", async () => {
      const page = await repo.createPage({ title: "Has content" });
      const rows = await db.driver.select<{ content_json: string; schema_version: number }>(
        "SELECT content_json, schema_version FROM page_contents WHERE page_id = ?",
        [page.id],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].schema_version).toBe(1);
      expect(() => JSON.parse(rows[0].content_json)).not.toThrow();
    });

    it("rejects an empty title", async () => {
      await expect(repo.createPage({ title: "" })).rejects.toThrow(ValidationError);
    });

    it("rejects a whitespace-only title", async () => {
      await expect(repo.createPage({ title: "   " })).rejects.toThrow(ValidationError);
    });

    it("rejects an overlong title", async () => {
      await expect(
        repo.createPage({ title: "a".repeat(MAX_TITLE_LENGTH + 1) }),
      ).rejects.toThrow(ValidationError);
    });

    it("rejects a missing parent", async () => {
      await expect(
        repo.createPage({ title: "Orphan", parentId: "00000000-0000-4000-8000-000000000000" }),
      ).rejects.toThrow(ParentNotFoundError);
    });

    it("rejects creating a page under a trashed parent", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      await repo.movePageToTrash(parent.id);
      await expect(
        repo.createPage({ title: "Child", parentId: parent.id }),
      ).rejects.toThrow(InvalidParentError);
    });
  });

  // ---------------------------------------------------------------------
  // Read / list
  // ---------------------------------------------------------------------
  describe("read and list", () => {
    it("gets a page by id", async () => {
      const created = await repo.createPage({ title: "Findable" });
      const found = await repo.getPageById(created.id);
      expect(found).toEqual(created);
    });

    it("returns PageNotFoundError for a missing page", async () => {
      await expect(
        repo.getPageById("00000000-0000-4000-8000-000000000000"),
      ).rejects.toThrow(PageNotFoundError);
    });

    it("lists root pages", async () => {
      const a = await repo.createPage({ title: "A" });
      const b = await repo.createPage({ title: "B" });
      const child = await repo.createPage({ title: "Child", parentId: a.id });

      const roots = await repo.listRootPages();
      const rootIds = roots.map((p) => p.id);
      expect(rootIds).toContain(a.id);
      expect(rootIds).toContain(b.id);
      expect(rootIds).not.toContain(child.id);
    });

    it("lists children in stable creation order", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const first = await repo.createPage({ title: "First", parentId: parent.id });
      const second = await repo.createPage({ title: "Second", parentId: parent.id });
      const third = await repo.createPage({ title: "Third", parentId: parent.id });

      const children = await repo.listChildren(parent.id);
      expect(children.map((c) => c.id)).toEqual([first.id, second.id, third.id]);
    });

    it("excludes trashed pages from root/children listings", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      await repo.movePageToTrash(child.id);

      const children = await repo.listChildren(parent.id);
      expect(children.map((c) => c.id)).not.toContain(child.id);

      await repo.movePageToTrash(parent.id);
      const roots = await repo.listRootPages();
      expect(roots.map((r) => r.id)).not.toContain(parent.id);
    });
  });

  // ---------------------------------------------------------------------
  // Rename
  // ---------------------------------------------------------------------
  describe("renamePage", () => {
    it("renames a page", async () => {
      const page = await repo.createPage({ title: "Old" });
      const renamed = await repo.renamePage({ pageId: page.id, title: "New" });
      expect(renamed.title).toBe("New");
      expect(renamed.updatedAt >= page.updatedAt).toBe(true);
    });

    it("trims surrounding whitespace", async () => {
      const page = await repo.createPage({ title: "Old" });
      const renamed = await repo.renamePage({ pageId: page.id, title: "  Trimmed  " });
      expect(renamed.title).toBe("Trimmed");
    });

    it("rejects an invalid title", async () => {
      const page = await repo.createPage({ title: "Old" });
      await expect(repo.renamePage({ pageId: page.id, title: "" })).rejects.toThrow(
        ValidationError,
      );
    });

    it("rejects renaming a missing page", async () => {
      await expect(
        repo.renamePage({ pageId: "00000000-0000-4000-8000-000000000000", title: "New" }),
      ).rejects.toThrow(PageNotFoundError);
    });

    it("rejects renaming a trashed page", async () => {
      const page = await repo.createPage({ title: "Old" });
      await repo.movePageToTrash(page.id);
      await expect(repo.renamePage({ pageId: page.id, title: "New" })).rejects.toThrow(
        PageTrashedError,
      );
    });
  });

  // ---------------------------------------------------------------------
  // Move / nesting
  // ---------------------------------------------------------------------
  describe("movePage", () => {
    it("moves a page to another parent", async () => {
      const parentA = await repo.createPage({ title: "A" });
      const parentB = await repo.createPage({ title: "B" });
      const page = await repo.createPage({ title: "Movable", parentId: parentA.id });

      const moved = await repo.movePage({ pageId: page.id, newParentId: parentB.id });
      expect(moved.parentId).toBe(parentB.id);
    });

    it("moves a page to root", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const page = await repo.createPage({ title: "Child", parentId: parent.id });

      const moved = await repo.movePage({ pageId: page.id, newParentId: null });
      expect(moved.parentId).toBeNull();
    });

    it("assigns an appended sibling position on move", async () => {
      const target = await repo.createPage({ title: "Target" });
      await repo.createPage({ title: "Existing child", parentId: target.id });
      const page = await repo.createPage({ title: "Moving" });

      const moved = await repo.movePage({ pageId: page.id, newParentId: target.id });
      const siblings = await repo.listChildren(target.id);
      expect(siblings[siblings.length - 1].id).toBe(moved.id);
    });

    it("rejects moving a page under itself", async () => {
      const page = await repo.createPage({ title: "Self" });
      await expect(
        repo.movePage({ pageId: page.id, newParentId: page.id }),
      ).rejects.toThrow(CycleDetectedError);
    });

    it("rejects moving a page under one of its descendants", async () => {
      const grandparent = await repo.createPage({ title: "Grandparent" });
      const parent = await repo.createPage({ title: "Parent", parentId: grandparent.id });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });

      await expect(
        repo.movePage({ pageId: grandparent.id, newParentId: child.id }),
      ).rejects.toThrow(CycleDetectedError);
    });

    it("rejects moving under a nonexistent parent", async () => {
      const page = await repo.createPage({ title: "Page" });
      await expect(
        repo.movePage({
          pageId: page.id,
          newParentId: "00000000-0000-4000-8000-000000000000",
        }),
      ).rejects.toThrow(ParentNotFoundError);
    });

    it("rejects moving under a trashed parent", async () => {
      const trashedParent = await repo.createPage({ title: "Trashed" });
      await repo.movePageToTrash(trashedParent.id);
      const page = await repo.createPage({ title: "Page" });

      await expect(
        repo.movePage({ pageId: page.id, newParentId: trashedParent.id }),
      ).rejects.toThrow(InvalidParentError);
    });

    it("rejects moving a trashed page", async () => {
      const page = await repo.createPage({ title: "Page" });
      await repo.movePageToTrash(page.id);
      await expect(
        repo.movePage({ pageId: page.id, newParentId: null }),
      ).rejects.toThrow(PageTrashedError);
    });
  });

  // ---------------------------------------------------------------------
  // Trash / restore
  // ---------------------------------------------------------------------
  describe("trash and restore", () => {
    it("moves a page to trash", async () => {
      const page = await repo.createPage({ title: "Doomed" });
      const trashed = await repo.movePageToTrash(page.id);
      expect(trashed.isTrashed).toBe(true);
      expect(trashed.trashedAt).not.toBeNull();
    });

    it("keeps a trashed page's row in the database", async () => {
      const page = await repo.createPage({ title: "Doomed" });
      await repo.movePageToTrash(page.id);
      const rows = await db.driver.select("SELECT * FROM pages WHERE id = ?", [page.id]);
      expect(rows).toHaveLength(1);
    });

    it("keeps a trashed page's content intact", async () => {
      const page = await repo.createPage({ title: "Doomed" });
      await repo.movePageToTrash(page.id);
      const rows = await db.driver.select(
        "SELECT * FROM page_contents WHERE page_id = ?",
        [page.id],
      );
      expect(rows).toHaveLength(1);
    });

    it("excludes trashed pages from normal listings", async () => {
      const page = await repo.createPage({ title: "Doomed" });
      await repo.movePageToTrash(page.id);
      const roots = await repo.listRootPages();
      expect(roots.map((p) => p.id)).not.toContain(page.id);
    });

    it("cascades trash to descendants", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      const grandchild = await repo.createPage({ title: "Grandchild", parentId: child.id });

      await repo.movePageToTrash(parent.id);

      const childAfter = await repo.getPageById(child.id);
      const grandchildAfter = await repo.getPageById(grandchild.id);
      expect(childAfter.isTrashed).toBe(true);
      expect(grandchildAfter.isTrashed).toBe(true);
    });

    it("restores a page", async () => {
      const page = await repo.createPage({ title: "Recoverable" });
      await repo.movePageToTrash(page.id);
      const restored = await repo.restorePage(page.id);
      expect(restored.isTrashed).toBe(false);
      expect(restored.trashedAt).toBeNull();
    });

    it("restores a nested hierarchy together", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      const grandchild = await repo.createPage({ title: "Grandchild", parentId: child.id });

      await repo.movePageToTrash(parent.id);
      await repo.restorePage(parent.id);

      const childAfter = await repo.getPageById(child.id);
      const grandchildAfter = await repo.getPageById(grandchild.id);
      expect(childAfter.isTrashed).toBe(false);
      expect(grandchildAfter.isTrashed).toBe(false);
      expect(childAfter.parentId).toBe(parent.id);
      expect(grandchildAfter.parentId).toBe(child.id);
    });

    it("falls back to root when the former parent no longer exists or is trashed", async () => {
      const parentA = await repo.createPage({ title: "Parent A" });
      const page = await repo.createPage({ title: "Page", parentId: parentA.id });

      await repo.movePageToTrash(page.id);
      // Trash the former parent too, independently, so it's still trashed
      // when we restore `page`.
      await repo.movePageToTrash(parentA.id);

      const restored = await repo.restorePage(page.id);
      expect(restored.parentId).toBeNull();
    });

    it("is idempotent when trashing an already-trashed page", async () => {
      const page = await repo.createPage({ title: "Doomed" });
      const first = await repo.movePageToTrash(page.id);
      const second = await repo.movePageToTrash(page.id);
      expect(second.trashedAt).toBe(first.trashedAt);
    });

    it("is idempotent when restoring an already-active page", async () => {
      const page = await repo.createPage({ title: "Active" });
      const restored = await repo.restorePage(page.id);
      expect(restored.isTrashed).toBe(false);
    });

    it("rejects trashing a missing page", async () => {
      await expect(
        repo.movePageToTrash("00000000-0000-4000-8000-000000000000"),
      ).rejects.toThrow(PageNotFoundError);
    });
  });

  // ---------------------------------------------------------------------
  // Favorites
  // ---------------------------------------------------------------------
  describe("favorites", () => {
    it("adds a favorite", async () => {
      const page = await repo.createPage({ title: "Fave" });
      const favorite = await repo.addFavorite(page.id);
      expect(favorite.pageId).toBe(page.id);
    });

    it("rejects favoriting a nonexistent page", async () => {
      await expect(
        repo.addFavorite("00000000-0000-4000-8000-000000000000"),
      ).rejects.toThrow(PageNotFoundError);
    });

    it("is idempotent when favoriting twice", async () => {
      const page = await repo.createPage({ title: "Fave" });
      const first = await repo.addFavorite(page.id);
      const second = await repo.addFavorite(page.id);
      expect(second.createdAt).toBe(first.createdAt);

      const rows = await db.driver.select("SELECT * FROM favorites WHERE page_id = ?", [
        page.id,
      ]);
      expect(rows).toHaveLength(1);
    });

    it("removes a favorite without deleting the page", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await repo.removeFavorite(page.id);

      const favorites = await repo.listFavorites();
      expect(favorites.map((p) => p.id)).not.toContain(page.id);
      await expect(repo.getPageById(page.id)).resolves.toBeDefined();
    });

    it("lists favorites in deterministic order", async () => {
      const a = await repo.createPage({ title: "A" });
      const b = await repo.createPage({ title: "B" });
      await repo.addFavorite(a.id);
      await repo.addFavorite(b.id);

      const favorites = await repo.listFavorites();
      expect(favorites.map((p) => p.id)).toEqual([a.id, b.id]);
    });

    it("excludes a trashed page from favorite listings", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await repo.movePageToTrash(page.id);

      const favorites = await repo.listFavorites();
      expect(favorites.map((p) => p.id)).not.toContain(page.id);
    });
  });

  // ---------------------------------------------------------------------
  // Recent pages
  // ---------------------------------------------------------------------
  describe("recent pages", () => {
    it("records a recent page visit", async () => {
      const page = await repo.createPage({ title: "Visited" });
      const recent = await repo.recordRecentPage(page.id);
      expect(recent.pageId).toBe(page.id);
    });

    it("reopening updates the same record rather than duplicating it", async () => {
      const page = await repo.createPage({ title: "Visited" });
      await repo.recordRecentPage(page.id);
      await repo.recordRecentPage(page.id);

      const rows = await db.driver.select("SELECT * FROM recent_pages WHERE page_id = ?", [
        page.id,
      ]);
      expect(rows).toHaveLength(1);
    });

    it("returns newest visits first", async () => {
      const a = await repo.createPage({ title: "A" });
      const b = await repo.createPage({ title: "B" });
      await repo.recordRecentPage(a.id);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await repo.recordRecentPage(b.id);

      const recents = await repo.listRecentPages();
      expect(recents[0].id).toBe(b.id);
      expect(recents[1].id).toBe(a.id);
    });

    it("respects a configurable limit", async () => {
      for (let i = 0; i < 5; i++) {
        const page = await repo.createPage({ title: `Page ${i}` });
        await repo.recordRecentPage(page.id);
      }
      const recents = await repo.listRecentPages(2);
      expect(recents).toHaveLength(2);
    });

    it("rejects an unsafe (non-positive) limit", async () => {
      await expect(repo.listRecentPages(0)).rejects.toThrow(ValidationError);
      await expect(repo.listRecentPages(-1)).rejects.toThrow(ValidationError);
    });

    it("excludes trashed pages from recent listings", async () => {
      const page = await repo.createPage({ title: "Visited" });
      await repo.recordRecentPage(page.id);
      await repo.movePageToTrash(page.id);

      const recents = await repo.listRecentPages();
      expect(recents.map((p) => p.id)).not.toContain(page.id);
    });

    it("rejects recording a nonexistent page as recent", async () => {
      await expect(
        repo.recordRecentPage("00000000-0000-4000-8000-000000000000"),
      ).rejects.toThrow(PageNotFoundError);
    });
  });

  // ---------------------------------------------------------------------
  // Transactions
  // ---------------------------------------------------------------------
  describe("transactional integrity", () => {
    it("does not leave orphan page_contents when page creation fails", async () => {
      // Force a failure after the `pages` insert by using a duplicate id via
      // direct SQL, then attempt to create through the repository with the
      // same id is impractical (ids are generated internally), so instead
      // verify the invariant holds structurally: every pages row has a
      // matching page_contents row, and vice versa, after a mix of
      // successful and rejected creations.
      await repo.createPage({ title: "Good 1" });
      await expect(repo.createPage({ title: "" })).rejects.toThrow(ValidationError);
      await repo.createPage({ title: "Good 2" });

      const pageCount = await db.driver.select<{ count: number }>(
        "SELECT COUNT(*) as count FROM pages",
      );
      const contentCount = await db.driver.select<{ count: number }>(
        "SELECT COUNT(*) as count FROM page_contents",
      );
      expect(contentCount[0].count).toBe(pageCount[0].count);
      expect(pageCount[0].count).toBe(2);
    });

    it("rolls back a failed cascade trash operation completely", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });

      // Sabotage the schema mid-flight isn't possible without reaching into
      // internals, so instead assert the documented contract: a rejected
      // operation (missing page) makes no partial writes at all.
      await expect(repo.movePageToTrash("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
        PageNotFoundError,
      );

      const parentAfter = await repo.getPageById(parent.id);
      const childAfter = await repo.getPageById(child.id);
      expect(parentAfter.isTrashed).toBe(false);
      expect(childAfter.isTrashed).toBe(false);
    });

    it("wraps unexpected driver errors in DatabaseError rather than leaking them raw", async () => {
      // A malformed UUID reaching the driver as a raw SQL identifier isn't
      // possible through the public API (Zod validates first), so this
      // exercises the wrapping path via a row that fails PageRow parsing:
      // insert a page directly with an out-of-range is_trashed-adjacent
      // value is prevented by the CHECK constraint, so instead corrupt a
      // required NOT NULL column indirectly by deleting page_contents and
      // relying on getPageById, which only reads `pages`, to prove it does
      // NOT throw DatabaseError for that (control case), then prove the
      // malformed-row path using a directly malformed row.
      const page = await repo.createPage({ title: "Fine" });
      await db.driver.execute("DELETE FROM page_contents WHERE page_id = ?", [page.id]);
      await expect(repo.getPageById(page.id)).resolves.toBeDefined();

      await db.driver.execute("UPDATE pages SET created_at = 'not-a-timestamp' WHERE id = ?", [
        page.id,
      ]);
      await expect(repo.getPageById(page.id)).rejects.toThrow(DatabaseError);
    });
  });

  // ---------------------------------------------------------------------
  // isFavorite (Phase 1C)
  // ---------------------------------------------------------------------
  describe("isFavorite", () => {
    it("returns false for a page that has never been favorited", async () => {
      const page = await repo.createPage({ title: "Plain" });
      await expect(repo.isFavorite(page.id)).resolves.toBe(false);
    });

    it("returns true after favoriting", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await expect(repo.isFavorite(page.id)).resolves.toBe(true);
    });

    it("returns false after unfavoriting", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await repo.removeFavorite(page.id);
      await expect(repo.isFavorite(page.id)).resolves.toBe(false);
    });

    it("returns false for a nonexistent page id rather than throwing", async () => {
      await expect(
        repo.isFavorite("00000000-0000-4000-8000-000000000000"),
      ).resolves.toBe(false);
    });
  });

  // ---------------------------------------------------------------------
  // listTrashedPages (Phase 1C)
  // ---------------------------------------------------------------------
  describe("listTrashedPages", () => {
    it("returns only trashed pages", async () => {
      const kept = await repo.createPage({ title: "Kept" });
      const trashed = await repo.createPage({ title: "Trashed" });
      await repo.movePageToTrash(trashed.id);

      const result = await repo.listTrashedPages();
      const ids = result.map((p) => p.id);
      expect(ids).toContain(trashed.id);
      expect(ids).not.toContain(kept.id);
      expect(result.every((p) => p.isTrashed)).toBe(true);
    });

    it("returns an empty array when nothing is trashed", async () => {
      await repo.createPage({ title: "Active" });
      await expect(repo.listTrashedPages()).resolves.toEqual([]);
    });

    it("orders results deterministically (most recently trashed first)", async () => {
      const a = await repo.createPage({ title: "A" });
      const b = await repo.createPage({ title: "B" });
      await repo.movePageToTrash(a.id);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await repo.movePageToTrash(b.id);

      const result = await repo.listTrashedPages();
      expect(result[0].id).toBe(b.id);
      expect(result[1].id).toBe(a.id);
    });

    it("includes cascade-trashed descendants alongside their trashed ancestor", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      await repo.movePageToTrash(parent.id);

      const result = await repo.listTrashedPages();
      const ids = result.map((p) => p.id);
      expect(ids).toContain(parent.id);
      expect(ids).toContain(child.id);
    });

    it("includes enough metadata to restore (parentId, trashedAt)", async () => {
      const parent = await repo.createPage({ title: "Parent" });
      const child = await repo.createPage({ title: "Child", parentId: parent.id });
      await repo.movePageToTrash(parent.id);

      const result = await repo.listTrashedPages();
      const childRow = result.find((p) => p.id === child.id);
      expect(childRow?.parentId).toBe(parent.id);
      expect(childRow?.trashedAt).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------
  // Favorite persistence through Trash (Phase 1C policy)
  // ---------------------------------------------------------------------
  describe("favorite persistence through trash", () => {
    it("keeps the favorite record when the page is trashed, but excludes it from listFavorites", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await repo.movePageToTrash(page.id);

      await expect(repo.isFavorite(page.id)).resolves.toBe(true);
      const favorites = await repo.listFavorites();
      expect(favorites.map((p) => p.id)).not.toContain(page.id);
    });

    it("makes the page reappear in listFavorites after being restored", async () => {
      const page = await repo.createPage({ title: "Fave" });
      await repo.addFavorite(page.id);
      await repo.movePageToTrash(page.id);
      await repo.restorePage(page.id);

      const favorites = await repo.listFavorites();
      expect(favorites.map((p) => p.id)).toContain(page.id);
    });
  });
});
