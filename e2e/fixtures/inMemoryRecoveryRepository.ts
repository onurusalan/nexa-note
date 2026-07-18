import type { RecoveryRepository } from "../../src/repositories/recoveryRepository";
import { PageNotFoundError, RecoveryNotFoundError } from "../../src/domain/errors";
import type { RecoveryDraft } from "../../src/domain/version";
import type { InMemoryPageState } from "./inMemoryVersionRepository";

/** In-memory `RecoveryRepository` for the Playwright browser fixture. Mirrors the real SQL-driver-backed repository's contract. */
export function createInMemoryRecoveryRepository(
  pages: Map<string, InMemoryPageState>,
): RecoveryRepository {
  const drafts = new Map<string, RecoveryDraft>();

  return {
    async getDraft(pageId: string): Promise<RecoveryDraft | null> {
      return drafts.get(pageId) ?? null;
    },

    async upsertDraft(input): Promise<void> {
      const contentJson = JSON.stringify(input.blocks);
      drafts.set(input.pageId, {
        pageId: input.pageId,
        title: input.title,
        contentJson,
        contentSchemaVersion: 1,
        contentHash: `${input.title}::${contentJson}::1`,
        editorSessionId: input.editorSessionId,
        updatedAt: new Date().toISOString(),
        baseSavedHash: input.baseSavedHash,
      });
    },

    async discardDraft(pageId: string): Promise<void> {
      drafts.delete(pageId);
    },

    async restoreDraft(pageId: string) {
      const page = pages.get(pageId);
      if (!page) throw new PageNotFoundError(pageId);
      const draft = drafts.get(pageId);
      if (!draft) throw new RecoveryNotFoundError(pageId);

      page.title = draft.title;
      page.contentJson = draft.contentJson;
      page.contentSchemaVersion = draft.contentSchemaVersion;
      drafts.delete(pageId);

      return {
        page: {
          id: pageId,
          parent_id: null,
          title: page.title,
          icon: null,
          position: 0,
          is_trashed: 0,
          trashed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        contentJson: draft.contentJson,
        contentSchemaVersion: draft.contentSchemaVersion,
        restoredVersionId: "recovered",
        beforeRestoreVersionId: "before_restore",
      };
    },
  };
}

export { type RecoveryDraft };
