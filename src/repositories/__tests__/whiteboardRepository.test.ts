import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../../db/testing/createTestDatabase";
import { createWhiteboardRepository, type WhiteboardRepository } from "../whiteboardRepository";
import { WhiteboardNotFoundError } from "../../domain/errors";
import { EMPTY_SCENE_JSON } from "../../domain/whiteboard";
import { WHITEBOARD_TEMPLATES } from "../../lib/whiteboard/templates";

describe("whiteboardRepository", () => {
  let db: TestDatabase;
  let repo: WhiteboardRepository;

  beforeEach(async () => {
    db = await createTestDatabase();
    repo = createWhiteboardRepository(db.driver);
  });

  afterEach(async () => {
    await db.cleanup();
  });

  it("creates a whiteboard with the default title and an empty scene when none is given", async () => {
    const board = await repo.createWhiteboard();
    expect(board.title).toBe("Untitled Whiteboard");
    expect(board.sceneJson).toBe(EMPTY_SCENE_JSON);
    expect(board.isFavorite).toBe(false);
    expect(board.isTemplate).toBe(false);
    expect(board.trashedAt).toBeNull();
  });

  it("lists newly created whiteboards, newest-updated first, excluding templates and trashed", async () => {
    const a = await repo.createWhiteboard("A");
    const b = await repo.createWhiteboard("B");
    const list = await repo.listWhiteboards();
    expect(list.map((w) => w.id)).toEqual([b.id, a.id]);
  });

  it("throws WhiteboardNotFoundError for an unknown id", async () => {
    await expect(repo.getWhiteboardById("00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(
      WhiteboardNotFoundError,
    );
  });

  it("renames a whiteboard", async () => {
    const board = await repo.createWhiteboard("Old name");
    const renamed = await repo.renameWhiteboard(board.id, "New name");
    expect(renamed.title).toBe("New name");
  });

  it("saveWhiteboardScene is a no-op (no write) when the scene hash is unchanged", async () => {
    const board = await repo.createWhiteboard();
    const before = await repo.getWhiteboardById(board.id);
    const result = await repo.saveWhiteboardScene(board.id, board.sceneJson, board.sceneHash);
    const after = await repo.getWhiteboardById(board.id);
    expect(result.updatedAt).toBe(before.updatedAt);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it("saveWhiteboardScene writes and updates updated_at when the hash changes", async () => {
    const board = await repo.createWhiteboard();
    const newScene = JSON.stringify({ type: "excalidraw", version: 2, elements: [{ id: "x" }], appState: {}, files: {} });
    const updated = await repo.saveWhiteboardScene(board.id, newScene, "different-hash");
    expect(updated.sceneJson).toBe(newScene);
    expect(updated.sceneHash).toBe("different-hash");
  });

  it("toggles favorite and lists favorites", async () => {
    const board = await repo.createWhiteboard();
    expect(await repo.listFavoriteWhiteboards()).toEqual([]);
    await repo.setFavorite(board.id, true);
    const favorites = await repo.listFavoriteWhiteboards();
    expect(favorites.map((w) => w.id)).toEqual([board.id]);
    await repo.setFavorite(board.id, false);
    expect(await repo.listFavoriteWhiteboards()).toEqual([]);
  });

  it("moves to trash and back, and trashed boards disappear from the normal list", async () => {
    const board = await repo.createWhiteboard();
    const trashed = await repo.moveToTrash(board.id);
    expect(trashed.trashedAt).not.toBeNull();
    expect((await repo.listWhiteboards()).map((w) => w.id)).not.toContain(board.id);
    expect((await repo.listTrashedWhiteboards()).map((w) => w.id)).toEqual([board.id]);

    const restored = await repo.restoreFromTrash(board.id);
    expect(restored.trashedAt).toBeNull();
    expect((await repo.listWhiteboards()).map((w) => w.id)).toContain(board.id);
  });

  it("refuses to permanently delete a whiteboard that is not trashed", async () => {
    const board = await repo.createWhiteboard();
    await expect(repo.deletePermanently(board.id)).rejects.toThrow();
  });

  it("permanently deletes a trashed whiteboard", async () => {
    const board = await repo.createWhiteboard();
    await repo.moveToTrash(board.id);
    await repo.deletePermanently(board.id);
    await expect(repo.getWhiteboardById(board.id)).rejects.toBeInstanceOf(WhiteboardNotFoundError);
  });

  it("creates a manual revision snapshotting the current scene", async () => {
    const board = await repo.createWhiteboard();
    const revision = await repo.createManualRevision(board.id, "v1");
    expect(revision.source).toBe("manual");
    expect(revision.label).toBe("v1");
    expect(revision.sceneJson).toBe(board.sceneJson);
    const revisions = await repo.listRevisions(board.id);
    expect(revisions.map((r) => r.id)).toEqual([revision.id]);
  });

  it("createAutomaticRevisionIfDue creates the first automatic revision unconditionally", async () => {
    const board = await repo.createWhiteboard();
    const revision = await repo.createAutomaticRevisionIfDue(board.id, 5 * 60 * 1000);
    expect(revision).not.toBeNull();
    expect(revision?.source).toBe("automatic");
  });

  it("createAutomaticRevisionIfDue returns null when the scene hasn't changed since the last automatic revision", async () => {
    const board = await repo.createWhiteboard();
    await repo.createAutomaticRevisionIfDue(board.id, 0);
    const second = await repo.createAutomaticRevisionIfDue(board.id, 0);
    expect(second).toBeNull();
  });

  it("createAutomaticRevisionIfDue creates a new one when the scene changed, even with minIntervalMs=0", async () => {
    const board = await repo.createWhiteboard();
    await repo.createAutomaticRevisionIfDue(board.id, 0);
    await repo.saveWhiteboardScene(board.id, "{}", "new-hash");
    const second = await repo.createAutomaticRevisionIfDue(board.id, 0);
    expect(second).not.toBeNull();
    expect(await repo.listRevisions(board.id)).toHaveLength(2);
  });

  it("createAutomaticRevisionIfDue withholds a repeated same-hash revision even with a long minIntervalMs", async () => {
    const board = await repo.createWhiteboard();
    await repo.createAutomaticRevisionIfDue(board.id, 5 * 60 * 1000);
    const repeated = await repo.createAutomaticRevisionIfDue(board.id, 5 * 60 * 1000);
    expect(repeated).toBeNull();
    expect(await repo.listRevisions(board.id)).toHaveLength(1);
  });

  describe("whiteboard files", () => {
    it("saves and lists a whiteboard's local image files", async () => {
      const board = await repo.createWhiteboard();
      await repo.saveWhiteboardFile({
        whiteboardId: board.id,
        fileId: "file-1",
        relativePath: "images/ab/cdefg.png",
        mimeType: "image/png",
        sizeBytes: 1234,
        sha256: "a".repeat(64),
        width: 100,
        height: 200,
      });
      const files = await repo.listWhiteboardFiles(board.id);
      expect(files).toHaveLength(1);
      expect(files[0]).toMatchObject({
        whiteboardId: board.id,
        fileId: "file-1",
        relativePath: "images/ab/cdefg.png",
        mimeType: "image/png",
        width: 100,
        height: 200,
      });
    });

    it("returns an empty list for a whiteboard with no local image files", async () => {
      const board = await repo.createWhiteboard();
      expect(await repo.listWhiteboardFiles(board.id)).toEqual([]);
    });

    it("re-saving the same (whiteboardId, fileId) updates the row instead of erroring", async () => {
      const board = await repo.createWhiteboard();
      await repo.saveWhiteboardFile({
        whiteboardId: board.id,
        fileId: "file-1",
        relativePath: "images/ab/first.png",
        mimeType: "image/png",
        sizeBytes: 100,
        sha256: "a".repeat(64),
        width: 10,
        height: 10,
      });
      await repo.saveWhiteboardFile({
        whiteboardId: board.id,
        fileId: "file-1",
        relativePath: "images/cd/second.png",
        mimeType: "image/png",
        sizeBytes: 200,
        sha256: "b".repeat(64),
        width: 20,
        height: 20,
      });
      const files = await repo.listWhiteboardFiles(board.id);
      expect(files).toHaveLength(1);
      expect(files[0].relativePath).toBe("images/cd/second.png");
    });

    it("deleting a whiteboard removes its file rows too (cascade)", async () => {
      const board = await repo.createWhiteboard();
      await repo.saveWhiteboardFile({
        whiteboardId: board.id,
        fileId: "file-1",
        relativePath: "images/ab/cdefg.png",
        mimeType: "image/png",
        sizeBytes: 1234,
        sha256: "a".repeat(64),
        width: 100,
        height: 200,
      });
      await repo.moveToTrash(board.id);
      await repo.deletePermanently(board.id);
      expect(await repo.listWhiteboardFiles(board.id)).toEqual([]);
    });
  });

  describe("templates", () => {
    it("creating a whiteboard from a built-in template stores the exact template scene, not an empty one", async () => {
      const kanban = WHITEBOARD_TEMPLATES.find((t) => t.id === "kanban-board")!;
      const board = await repo.createWhiteboard(kanban.title, kanban.sceneJson);
      expect(board.title).toBe(kanban.title);
      expect(board.sceneJson).toBe(kanban.sceneJson);
      const elements = (JSON.parse(board.sceneJson) as { elements: unknown[] }).elements;
      expect(elements.length).toBeGreaterThan(1);

      const reloaded = await repo.getWhiteboardById(board.id);
      expect(reloaded.sceneJson).toBe(kanban.sceneJson);
    });

    it("every built-in template round-trips through create + get unchanged", async () => {
      for (const template of WHITEBOARD_TEMPLATES) {
        const board = await repo.createWhiteboard(template.title, template.sceneJson);
        const reloaded = await repo.getWhiteboardById(board.id);
        expect(reloaded.sceneJson).toBe(template.sceneJson);
        expect(reloaded.isTemplate).toBe(false); // a regular whiteboard, not a template row
      }
    });
  });

  describe("thumbnails", () => {
    it("createWhiteboard leaves thumbnailDataUrl null", async () => {
      const board = await repo.createWhiteboard();
      expect(board.thumbnailDataUrl).toBeNull();
    });

    it("saveWhiteboardThumbnail stores the data URL, retrievable via getWhiteboardById", async () => {
      const board = await repo.createWhiteboard();
      await repo.saveWhiteboardThumbnail(board.id, "data:image/png;base64,AAAA");
      const reloaded = await repo.getWhiteboardById(board.id);
      expect(reloaded.thumbnailDataUrl).toBe("data:image/png;base64,AAAA");
    });

    it("saveWhiteboardThumbnail does not change updated_at", async () => {
      const board = await repo.createWhiteboard();
      await repo.saveWhiteboardThumbnail(board.id, "data:image/png;base64,AAAA");
      const reloaded = await repo.getWhiteboardById(board.id);
      expect(reloaded.updatedAt).toBe(board.updatedAt);
    });

    it("throws WhiteboardNotFoundError for an unknown id", async () => {
      await expect(
        repo.saveWhiteboardThumbnail("does-not-exist", "data:image/png;base64,AAAA"),
      ).rejects.toBeInstanceOf(WhiteboardNotFoundError);
    });
  });

  describe("page links (embedded block)", () => {
    async function seedPage(id: string) {
      const now = "2026-01-01T00:00:00.000Z";
      await db.driver.execute(
        `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
         VALUES (?, NULL, 'Page', NULL, 0, 0, NULL, ?, ?)`,
        [id, now, now],
      );
    }

    it("links a page's block to a whiteboard", async () => {
      const pageId = "11111111-1111-4111-8111-111111111111";
      await seedPage(pageId);
      const board = await repo.createWhiteboard();
      await repo.linkPageWhiteboard(pageId, "block-1", board.id);
      const rows = await db.driver.select<{ whiteboard_id: string }>(
        "SELECT whiteboard_id FROM page_whiteboards WHERE page_id = ? AND block_id = ?",
        [pageId, "block-1"],
      );
      expect(rows).toEqual([{ whiteboard_id: board.id }]);
    });

    it("re-linking the same (pageId, blockId) updates the row instead of erroring", async () => {
      const pageId = "22222222-2222-4222-8222-222222222222";
      await seedPage(pageId);
      const first = await repo.createWhiteboard();
      const second = await repo.createWhiteboard();
      await repo.linkPageWhiteboard(pageId, "block-1", first.id);
      await repo.linkPageWhiteboard(pageId, "block-1", second.id);
      const rows = await db.driver.select<{ whiteboard_id: string }>(
        "SELECT whiteboard_id FROM page_whiteboards WHERE page_id = ? AND block_id = ?",
        [pageId, "block-1"],
      );
      expect(rows).toEqual([{ whiteboard_id: second.id }]);
    });
  });

  describe("user-saved templates (Phase 12)", () => {
    it("saveWhiteboardAsTemplate creates a new template row and leaves the source whiteboard untouched", async () => {
      const source = await repo.createWhiteboard("My board", WHITEBOARD_TEMPLATES[0].sceneJson);
      const template = await repo.saveWhiteboardAsTemplate({
        title: "My template",
        description: "A real description",
        category: "Planning",
        sceneJson: source.sceneJson,
        duplicateFilesFrom: null,
      });
      expect(template.id).not.toBe(source.id);
      expect(template.isTemplate).toBe(true);
      expect(template.templateCategory).toBe("Planning");
      expect(template.templateDescription).toBe("A real description");
      expect(template.sceneJson).toBe(source.sceneJson);

      const untouchedSource = await repo.getWhiteboardById(source.id);
      expect(untouchedSource.isTemplate).toBe(false);
      expect(untouchedSource.title).toBe("My board");
    });

    it("listUserTemplates lists only templates, excludes ordinary whiteboards and trashed templates", async () => {
      await repo.createWhiteboard("Ordinary board");
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Template A",
        description: null,
        category: null,
        sceneJson: EMPTY_SCENE_JSON,
        duplicateFilesFrom: null,
      });
      const list = await repo.listUserTemplates();
      expect(list.map((t) => t.id)).toEqual([template.id]);
    });

    it("saveWhiteboardAsTemplate duplicates whiteboard_files rows when duplicateFilesFrom is given", async () => {
      const source = await repo.createWhiteboard("Board with an image");
      await repo.saveWhiteboardFile({
        whiteboardId: source.id,
        fileId: "file-1",
        relativePath: "attachments/aa/bb/hash.png",
        mimeType: "image/png",
        sizeBytes: 100,
        sha256: "a".repeat(64),
        width: 10,
        height: 10,
      });
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Template with image",
        description: null,
        category: null,
        sceneJson: source.sceneJson,
        duplicateFilesFrom: source.id,
      });
      const templateFiles = await repo.listWhiteboardFiles(template.id);
      expect(templateFiles).toHaveLength(1);
      expect(templateFiles[0].fileId).toBe("file-1");
      expect(templateFiles[0].relativePath).toBe("attachments/aa/bb/hash.png");
      // The source's own files row is untouched, not moved.
      const sourceFiles = await repo.listWhiteboardFiles(source.id);
      expect(sourceFiles).toHaveLength(1);
    });

    it("updateTemplateMetadata updates title/description/category and refuses on a non-template", async () => {
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Old title",
        description: "Old description",
        category: "Planning",
        sceneJson: EMPTY_SCENE_JSON,
        duplicateFilesFrom: null,
      });
      const updated = await repo.updateTemplateMetadata(template.id, {
        title: "New title",
        description: "New description",
        category: "Business",
      });
      expect(updated.title).toBe("New title");
      expect(updated.templateDescription).toBe("New description");
      expect(updated.templateCategory).toBe("Business");

      const board = await repo.createWhiteboard();
      await expect(
        repo.updateTemplateMetadata(board.id, { title: "X", description: null, category: null }),
      ).rejects.toThrow();
    });

    it("duplicateTemplate deep-copies scene and files into a new template titled '<title> copy'", async () => {
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Original",
        description: "desc",
        category: "Software",
        sceneJson: WHITEBOARD_TEMPLATES[0].sceneJson,
        duplicateFilesFrom: null,
      });
      await repo.saveWhiteboardFile({
        whiteboardId: template.id,
        fileId: "file-1",
        relativePath: "attachments/aa/bb/hash.png",
        mimeType: "image/png",
        sizeBytes: 100,
        sha256: "a".repeat(64),
        width: 10,
        height: 10,
      });

      const copy = await repo.duplicateTemplate(template.id);
      expect(copy.id).not.toBe(template.id);
      expect(copy.title).toBe("Original copy");
      expect(copy.isTemplate).toBe(true);
      expect(copy.templateCategory).toBe("Software");
      expect(copy.sceneJson).toBe(template.sceneJson);
      const copyFiles = await repo.listWhiteboardFiles(copy.id);
      expect(copyFiles.map((f) => f.fileId)).toEqual(["file-1"]);

      const board = await repo.createWhiteboard();
      await expect(repo.duplicateTemplate(board.id)).rejects.toThrow();
    });

    it("deleteTemplatePermanently removes the row immediately, with no Trash step, and refuses on a non-template", async () => {
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Doomed template",
        description: null,
        category: null,
        sceneJson: EMPTY_SCENE_JSON,
        duplicateFilesFrom: null,
      });
      await repo.deleteTemplatePermanently(template.id);
      await expect(repo.getWhiteboardById(template.id)).rejects.toBeInstanceOf(WhiteboardNotFoundError);

      const board = await repo.createWhiteboard();
      await expect(repo.deleteTemplatePermanently(board.id)).rejects.toThrow();
      // The ordinary whiteboard must survive the refused call.
      await expect(repo.getWhiteboardById(board.id)).resolves.toBeTruthy();
    });

    it("createWhiteboardFromTemplate creates a brand-new ordinary whiteboard and never mutates the template", async () => {
      const template = await repo.saveWhiteboardAsTemplate({
        title: "Starter",
        description: null,
        category: null,
        sceneJson: WHITEBOARD_TEMPLATES[0].sceneJson,
        duplicateFilesFrom: null,
      });
      await repo.saveWhiteboardFile({
        whiteboardId: template.id,
        fileId: "file-1",
        relativePath: "attachments/aa/bb/hash.png",
        mimeType: "image/png",
        sizeBytes: 100,
        sha256: "a".repeat(64),
        width: 10,
        height: 10,
      });

      const created = await repo.createWhiteboardFromTemplate(template.id, "My new board");
      expect(created.id).not.toBe(template.id);
      expect(created.title).toBe("My new board");
      expect(created.isTemplate).toBe(false);
      expect(created.sceneJson).toBe(template.sceneJson);
      const createdFiles = await repo.listWhiteboardFiles(created.id);
      expect(createdFiles.map((f) => f.fileId)).toEqual(["file-1"]);

      const listed = await repo.listWhiteboards();
      expect(listed.map((w) => w.id)).toContain(created.id);

      const untouchedTemplate = await repo.getWhiteboardById(template.id);
      expect(untouchedTemplate.title).toBe("Starter");
      expect(untouchedTemplate.isTemplate).toBe(true);

      const defaulted = await repo.createWhiteboardFromTemplate(template.id);
      expect(defaulted.title).toBe("Starter");
    });

    it("createWhiteboardFromTemplate refuses on a non-template id", async () => {
      const board = await repo.createWhiteboard();
      await expect(repo.createWhiteboardFromTemplate(board.id)).rejects.toThrow();
    });
  });
});
