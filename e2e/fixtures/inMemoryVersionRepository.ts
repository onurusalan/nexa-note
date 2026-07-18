import type { VersionRepository } from "../../src/repositories/versionRepository";
import { PageNotFoundError, PageTrashedError, VersionNotFoundError } from "../../src/domain/errors";
import type { PageVersion, VersionSource } from "../../src/domain/version";
import { MAX_VERSION_LABEL_LENGTH } from "../../src/domain/version";

interface PageState {
  title: string;
  contentJson: string;
  contentSchemaVersion: number;
  isTrashed: boolean;
}

/**
 * In-memory `VersionRepository` for the Playwright browser fixture.
 * Reimplements the real dedup/restore logic (same shape as
 * `createSqlDriverVersionRecoveryOperations`) but **without the 5-minute
 * automatic-version cooldown** — every distinct save creates an automatic
 * version immediately, so Playwright tests can observe version creation
 * deterministically without controlling real time. Cooldown timing itself
 * is covered by Rust/Vitest unit tests (`automatic_versions_beyond_the_
 * retention_limit_are_pruned_but_manual_versions_are_kept`,
 * `a_second_distinct_save_within_the_cooldown_window_does_not_create_a_
 * version`), not re-verified here — see docs/TESTING_STRATEGY.md.
 */
export function createInMemoryVersionRepository(
  pages: Map<string, PageState>,
): VersionRepository {
  const versions: PageVersion[] = [];
  let counter = 0;

  function nextId(): string {
    counter += 1;
    return `00000000-0000-4000-9000-${String(counter).padStart(12, "0")}`;
  }

  function insertVersion(
    pageId: string,
    title: string,
    contentJson: string,
    contentSchemaVersion: number,
    source: VersionSource,
    label: string | null,
  ): PageVersion {
    const version: PageVersion = {
      id: nextId(),
      pageId,
      title,
      contentJson,
      contentSchemaVersion,
      contentHash: `${title}::${contentJson}::${contentSchemaVersion}`,
      source,
      label,
      createdAt: new Date().toISOString(),
      createdByAction: null,
    };
    versions.unshift(version); // newest first
    return version;
  }

  return {
    async listVersions(pageId: string): Promise<PageVersion[]> {
      return versions.filter((v) => v.pageId === pageId);
    },

    async savePageContentVersioned(input): Promise<{
      pageId: string;
      updatedAt: string;
      versionCreated: boolean;
      versionId: string | null;
    }> {
      const page = pages.get(input.pageId);
      if (!page) throw new PageNotFoundError(input.pageId);
      if (page.isTrashed) {
        throw new PageTrashedError(input.pageId, "cannot edit content of a trashed page");
      }
      page.contentJson = input.contentJson;
      page.contentSchemaVersion = input.contentSchemaVersion;

      const latest = versions.find((v) => v.pageId === input.pageId);
      const isDuplicate =
        latest !== undefined &&
        latest.contentJson === input.contentJson &&
        latest.title === page.title;

      let versionId: string | null = null;
      if (!isDuplicate) {
        const version = insertVersion(
          input.pageId,
          page.title,
          input.contentJson,
          input.contentSchemaVersion,
          "automatic",
          null,
        );
        versionId = version.id;
      }

      return {
        pageId: input.pageId,
        updatedAt: new Date().toISOString(),
        versionCreated: versionId !== null,
        versionId,
      };
    },

    async createManualVersion(input): Promise<PageVersion> {
      const page = pages.get(input.pageId);
      if (!page) throw new PageNotFoundError(input.pageId);
      const label = input.label?.trim();
      const normalizedLabel = label && label.length > 0 ? label.slice(0, MAX_VERSION_LABEL_LENGTH) : null;
      return insertVersion(
        input.pageId,
        page.title,
        page.contentJson,
        page.contentSchemaVersion,
        "manual",
        normalizedLabel,
      );
    },

    async restorePageVersion(pageId, versionId) {
      const page = pages.get(pageId);
      if (!page) throw new PageNotFoundError(pageId);
      const target = versions.find((v) => v.id === versionId && v.pageId === pageId);
      if (!target) throw new VersionNotFoundError(versionId);

      const beforeRestore = insertVersion(
        pageId,
        page.title,
        page.contentJson,
        page.contentSchemaVersion,
        "before_restore",
        null,
      );

      page.title = target.title;
      page.contentJson = target.contentJson;
      page.contentSchemaVersion = target.contentSchemaVersion;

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
        contentJson: target.contentJson,
        contentSchemaVersion: target.contentSchemaVersion,
        restoredVersionId: target.id,
        beforeRestoreVersionId: beforeRestore.id,
      };
    },
  };
}

export type { PageState as InMemoryPageState };
