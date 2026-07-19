import type { WhiteboardRepository } from "../../src/repositories/whiteboardRepository";
import { WhiteboardNotFoundError } from "../../src/domain/errors";
import {
  DEFAULT_WHITEBOARD_TITLE,
  EMPTY_SCENE_JSON,
  type Whiteboard,
  type WhiteboardFile,
} from "../../src/domain/whiteboard";

/**
 * In-memory `WhiteboardRepository` for the Playwright browser fixture —
 * exercises the real Whiteboards UI (list/create/open/autosave/
 * favorite/trash) against real WebKit without a real SQLite database.
 */
export function createInMemoryWhiteboardRepository(): WhiteboardRepository {
  const boards = new Map<string, Whiteboard>();
  const files = new Map<string, WhiteboardFile>();
  let counter = 0;

  function now(): string {
    return new Date().toISOString();
  }

  function getOrThrow(id: string): Whiteboard {
    const board = boards.get(id);
    if (!board) throw new WhiteboardNotFoundError(id);
    return board;
  }

  return {
    async listWhiteboards() {
      return Array.from(boards.values())
        .filter((b) => !b.trashedAt && !b.isTemplate)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },
    async listFavoriteWhiteboards() {
      return Array.from(boards.values())
        .filter((b) => !b.trashedAt && b.isFavorite)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },
    async listTrashedWhiteboards() {
      return Array.from(boards.values())
        .filter((b) => b.trashedAt)
        .sort((a, b) => ((a.trashedAt ?? "") < (b.trashedAt ?? "") ? 1 : -1));
    },
    async createWhiteboard(title, sceneJson) {
      counter += 1;
      const id = `whiteboard-${counter}`;
      const board: Whiteboard = {
        id,
        title: title ?? DEFAULT_WHITEBOARD_TITLE,
        sceneJson: sceneJson ?? EMPTY_SCENE_JSON,
        sceneHash: "initial-hash",
        isFavorite: false,
        isTemplate: false,
        templateCategory: null,
        templateDescription: null,
        thumbnailDataUrl: null,
        createdAt: now(),
        updatedAt: now(),
        trashedAt: null,
      };
      boards.set(id, board);
      return board;
    },
    async getWhiteboardById(id) {
      return getOrThrow(id);
    },
    async renameWhiteboard(id, title) {
      const board = { ...getOrThrow(id), title, updatedAt: now() };
      boards.set(id, board);
      return board;
    },
    async saveWhiteboardScene(id, sceneJson, sceneHash) {
      const existing = getOrThrow(id);
      if (existing.sceneHash === sceneHash) return existing;
      const board = { ...existing, sceneJson, sceneHash, updatedAt: now() };
      boards.set(id, board);
      return board;
    },
    async setFavorite(id, isFavorite) {
      const board = { ...getOrThrow(id), isFavorite, updatedAt: now() };
      boards.set(id, board);
      return board;
    },
    async moveToTrash(id) {
      const board = { ...getOrThrow(id), trashedAt: now(), updatedAt: now() };
      boards.set(id, board);
      return board;
    },
    async restoreFromTrash(id) {
      const board = { ...getOrThrow(id), trashedAt: null, updatedAt: now() };
      boards.set(id, board);
      return board;
    },
    async deletePermanently(id) {
      getOrThrow(id);
      boards.delete(id);
    },
    async createManualRevision(id, label) {
      const board = getOrThrow(id);
      return {
        id: `revision-${Date.now()}`,
        whiteboardId: id,
        sceneJson: board.sceneJson,
        sceneHash: board.sceneHash,
        source: "manual",
        label,
        createdAt: now(),
      };
    },
    async createAutomaticRevisionIfDue() {
      return null;
    },
    async listRevisions() {
      return [];
    },
    async saveWhiteboardFile(input) {
      const file: WhiteboardFile = { ...input, createdAt: now() };
      files.set(`${input.whiteboardId}:${input.fileId}`, file);
      return file;
    },
    async listWhiteboardFiles(whiteboardId) {
      return Array.from(files.values()).filter((f) => f.whiteboardId === whiteboardId);
    },
    async linkPageWhiteboard() {
      // No consumer reads `page_whiteboards` yet — see WhiteboardRepository's doc comment.
    },
    async saveWhiteboardThumbnail(id, thumbnailDataUrl) {
      const board = { ...getOrThrow(id), thumbnailDataUrl };
      boards.set(id, board);
    },
    async listUserTemplates() {
      return Array.from(boards.values())
        .filter((b) => !b.trashedAt && b.isTemplate)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },
    async saveWhiteboardAsTemplate(input) {
      counter += 1;
      const id = `template-${counter}`;
      const board: Whiteboard = {
        id,
        title: input.title,
        sceneJson: input.sceneJson,
        sceneHash: "template-hash",
        isFavorite: false,
        isTemplate: true,
        templateCategory: input.category,
        templateDescription: input.description,
        thumbnailDataUrl: null,
        createdAt: now(),
        updatedAt: now(),
        trashedAt: null,
      };
      boards.set(id, board);
      if (input.duplicateFilesFrom) {
        for (const file of Array.from(files.values())) {
          if (file.whiteboardId === input.duplicateFilesFrom) {
            files.set(`${id}:${file.fileId}`, { ...file, whiteboardId: id, createdAt: now() });
          }
        }
      }
      return board;
    },
    async updateTemplateMetadata(id, input) {
      const existing = getOrThrow(id);
      if (!existing.isTemplate) throw new Error("not a template");
      const board = {
        ...existing,
        title: input.title,
        templateCategory: input.category,
        templateDescription: input.description,
        updatedAt: now(),
      };
      boards.set(id, board);
      return board;
    },
    async duplicateTemplate(id) {
      const source = getOrThrow(id);
      if (!source.isTemplate) throw new Error("not a template");
      counter += 1;
      const newId = `template-${counter}`;
      const board: Whiteboard = {
        ...source,
        id: newId,
        title: `${source.title} copy`,
        createdAt: now(),
        updatedAt: now(),
      };
      boards.set(newId, board);
      for (const file of Array.from(files.values())) {
        if (file.whiteboardId === id) {
          files.set(`${newId}:${file.fileId}`, { ...file, whiteboardId: newId, createdAt: now() });
        }
      }
      return board;
    },
    async deleteTemplatePermanently(id) {
      const existing = getOrThrow(id);
      if (!existing.isTemplate) throw new Error("not a template");
      boards.delete(id);
    },
    async createWhiteboardFromTemplate(templateId, title) {
      const template = getOrThrow(templateId);
      if (!template.isTemplate) throw new Error("not a template");
      counter += 1;
      const newId = `whiteboard-${counter}`;
      const board: Whiteboard = {
        id: newId,
        title: title ?? template.title,
        sceneJson: template.sceneJson,
        sceneHash: template.sceneHash,
        isFavorite: false,
        isTemplate: false,
        templateCategory: null,
        templateDescription: null,
        thumbnailDataUrl: null,
        createdAt: now(),
        updatedAt: now(),
        trashedAt: null,
      };
      boards.set(newId, board);
      for (const file of Array.from(files.values())) {
        if (file.whiteboardId === templateId) {
          files.set(`${newId}:${file.fileId}`, { ...file, whiteboardId: newId, createdAt: now() });
        }
      }
      return board;
    },
  };
}
