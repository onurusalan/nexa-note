import type { Page } from "../domain/page";
import type { Whiteboard } from "../domain/whiteboard";
import { extractWhiteboardSearchTextFromSceneJson } from "../lib/search/whiteboardTextExtraction";
import type { PageRepository } from "./pageRepository";
import type { SearchRepository } from "./searchRepository";
import type { WhiteboardRepository } from "./whiteboardRepository";

/**
 * Phase 14 - incremental search-indexing side effects, layered around
 * the existing `PageRepository`/`WhiteboardRepository` implementations
 * as decorators rather than folded into either repository directly.
 * Keeps the primary CRUD repositories free of search concerns (they
 * remain the single source of truth - see `searchRepository.ts`'s own
 * "never let the search index become a source of truth" contract) and
 * keeps every indexing call-site in one place instead of scattered
 * across both repositories' write paths.
 *
 * Every indexing call is best-effort: a failure here is logged and
 * swallowed, never rethrown. Search is an optional, derived feature -
 * a transient indexing failure (or a database in which migration 0011
 * left FTS5 unavailable, see that migration's doc comment) must never
 * block or fail the primary page/whiteboard write it's attached to.
 */

function logIndexingFailure(operation: string, error: unknown): void {
  console.warn(`[nexanote:searchIndexing] operation=${operation} failed (non-fatal, primary write already committed)`, error);
}

async function safely(operation: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    logIndexingFailure(operation, error);
  }
}

/**
 * Wraps a `PageRepository` so every page create/rename/move/content-save/
 * trash/restore also keeps `searchRepository` in sync. Reads
 * `page_contents.plain_text` (via `getPageContent`) as the body text -
 * the existing canonical extractor already used for every other page
 * text need, never re-implemented here. Pages have no permanent-delete
 * path (see docs/DATABASE_SCHEMA.md), so there is no permanent-delete
 * hook to wire.
 */
export function withPageSearchIndexing(pageRepository: PageRepository, searchRepository: SearchRepository): PageRepository {
  async function indexPage(page: Page): Promise<void> {
    await safely("indexPage", async () => {
      const content = await pageRepository.getPageContent(page.id);
      await searchRepository.upsertDocument({
        entityType: "page",
        entityId: page.id,
        parentEntityId: page.parentId,
        title: page.title,
        body: content.plainText,
        metadataText: "",
        sourceUpdatedAt: page.updatedAt,
      });
    });
  }

  return {
    ...pageRepository,

    async createPage(input) {
      const page = await pageRepository.createPage(input);
      await indexPage(page);
      return page;
    },

    async renamePage(input) {
      const page = await pageRepository.renamePage(input);
      await indexPage(page);
      return page;
    },

    async movePage(input) {
      const page = await pageRepository.movePage(input);
      await indexPage(page);
      return page;
    },

    async movePageToTrash(id) {
      const page = await pageRepository.movePageToTrash(id);
      await safely("markPageTrashed", () => searchRepository.markDocumentTrashed("page", id));
      return page;
    },

    async restorePage(id) {
      const page = await pageRepository.restorePage(id);
      await indexPage(page);
      return page;
    },

    async savePageContent(input) {
      const result = await pageRepository.savePageContent(input);
      const page = await pageRepository.getPageById(input.pageId);
      await indexPage(page);
      return result;
    },
  };
}

/**
 * Wraps a `WhiteboardRepository` so every ordinary whiteboard create/
 * rename/scene-save/trash/restore/permanent-delete also keeps
 * `searchRepository` in sync, using `extractWhiteboardSearchTextFromSceneJson`
 * for body/metadata text. Template rows (`isTemplate: true`) are
 * deliberately excluded from indexing at the single `indexWhiteboard`
 * choke point below - templates aren't navigable content the way an
 * ordinary whiteboard or page is, so every template-producing method
 * (`saveWhiteboardAsTemplate`, `duplicateTemplate`, ...) safely no-ops
 * here without needing its own special case.
 */
export function withWhiteboardSearchIndexing(
  whiteboardRepository: WhiteboardRepository,
  searchRepository: SearchRepository,
): WhiteboardRepository {
  async function indexWhiteboard(whiteboard: Whiteboard): Promise<void> {
    if (whiteboard.isTemplate) return;
    await safely("indexWhiteboard", async () => {
      const extracted = extractWhiteboardSearchTextFromSceneJson(whiteboard.sceneJson);
      await searchRepository.upsertDocument({
        entityType: "whiteboard",
        entityId: whiteboard.id,
        parentEntityId: null,
        title: whiteboard.title,
        body: extracted.body,
        metadataText: extracted.metadataText,
        sourceUpdatedAt: whiteboard.updatedAt,
      });
    });
  }

  return {
    ...whiteboardRepository,

    async createWhiteboard(title, sceneJson) {
      const whiteboard = await whiteboardRepository.createWhiteboard(title, sceneJson);
      await indexWhiteboard(whiteboard);
      return whiteboard;
    },

    async renameWhiteboard(id, title) {
      const whiteboard = await whiteboardRepository.renameWhiteboard(id, title);
      await indexWhiteboard(whiteboard);
      return whiteboard;
    },

    async saveWhiteboardScene(id, sceneJson, sceneHash) {
      const whiteboard = await whiteboardRepository.saveWhiteboardScene(id, sceneJson, sceneHash);
      await indexWhiteboard(whiteboard);
      return whiteboard;
    },

    async moveToTrash(id) {
      const whiteboard = await whiteboardRepository.moveToTrash(id);
      if (!whiteboard.isTemplate) {
        await safely("markWhiteboardTrashed", () => searchRepository.markDocumentTrashed("whiteboard", id));
      }
      return whiteboard;
    },

    async restoreFromTrash(id) {
      const whiteboard = await whiteboardRepository.restoreFromTrash(id);
      await indexWhiteboard(whiteboard);
      return whiteboard;
    },

    async deletePermanently(id) {
      // Read before delete: need `isTemplate` to know whether this
      // entity was ever indexed in the first place (deleting a never-
      // indexed document is a harmless no-op either way, but avoids an
      // unnecessary search-repository call for the common template
      // case).
      const whiteboard = await whiteboardRepository.getWhiteboardById(id).catch(() => null);
      await whiteboardRepository.deletePermanently(id);
      if (whiteboard && !whiteboard.isTemplate) {
        await safely("deleteWhiteboardPermanently", () => searchRepository.deleteDocumentPermanently("whiteboard", id));
      }
    },

    async createWhiteboardFromTemplate(templateId, title) {
      const whiteboard = await whiteboardRepository.createWhiteboardFromTemplate(templateId, title);
      await indexWhiteboard(whiteboard);
      return whiteboard;
    },
  };
}
