import { invoke } from "@tauri-apps/api/core";
import type { SqlDriver } from "./sqlDriver";
import { withTransaction } from "./transaction";
import { generateId, nowIso } from "../domain/common";
import {
  DatabaseError,
  PageNotFoundError,
  PageTrashedError,
  RecoveryNotFoundError,
  VersionNotFoundError,
} from "../domain/errors";
import { pageRowSchema, PAGE_CONTENT_SCHEMA_VERSION, type PageRow } from "../domain/page";
import {
  MAX_VERSION_LABEL_LENGTH,
  pageVersionRowSchema,
  rowToPageVersion,
  type PageVersion,
  type PageVersionRow,
} from "../domain/version";
import { computeVersionHash } from "../lib/versionHash";

/**
 * Minimum time between two *automatic* version snapshots for the same
 * page. Must match `AUTOMATIC_VERSION_COOLDOWN_SECONDS` in
 * `src-tauri/src/db.rs` — see docs/VERSION_HISTORY_ARCHITECTURE.md
 * "Automatic Snapshot Policy".
 */
export const AUTOMATIC_VERSION_COOLDOWN_SECONDS = 5 * 60;
/** Must match `MAX_AUTOMATIC_VERSIONS_PER_PAGE` in `src-tauri/src/db.rs`. */
export const MAX_AUTOMATIC_VERSIONS_PER_PAGE = 100;

export interface SavePageContentVersionedInput {
  pageId: string;
  contentJson: string;
  contentSchemaVersion: number;
  plainText: string;
  editorSessionId: string;
}

export interface SavePageContentVersionedResult {
  pageId: string;
  updatedAt: string;
  versionCreated: boolean;
  versionId: string | null;
}

export interface CreateManualVersionInput {
  pageId: string;
  label: string | null;
}

export interface RestoreResult {
  page: PageRow;
  contentJson: string;
  contentSchemaVersion: number;
  restoredVersionId: string;
  beforeRestoreVersionId: string;
}

/**
 * Narrow transactional boundary for version-history and recovery
 * operations that must write more than one table atomically (canonical
 * save + version insert + draft cleanup; restore's before_restore
 * snapshot + canonical overwrite + draft cleanup) — mirrors
 * `AtomicPageOperations` (`src/db/atomicPageOperations.ts`) for the exact
 * same reason: see that file's doc comment and
 * docs/PERSISTENCE_ARCHITECTURE.md. Reading version/draft lists is a
 * single `SELECT` and stays on the plain `SqlDriver` path in
 * `versionRepository.ts`/`recoveryRepository.ts`.
 */
export interface VersionRecoveryOperations {
  savePageContentVersioned(
    input: SavePageContentVersionedInput,
  ): Promise<SavePageContentVersionedResult>;
  createManualVersion(input: CreateManualVersionInput): Promise<PageVersion>;
  restorePageVersion(pageId: string, versionId: string): Promise<RestoreResult>;
  restoreRecoveryDraft(pageId: string): Promise<RestoreResult>;
}

function parsePageRow(row: unknown): PageRow {
  const result = pageRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page row returned by the database", { cause: result.error });
  }
  return result.data;
}

function parseVersionRow(row: unknown): PageVersionRow {
  const result = pageVersionRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page_versions row returned by the database", {
      cause: result.error,
    });
  }
  return result.data;
}

function mapCommandError(code: unknown, context: { pageId?: string; versionId?: string }): never {
  if (code === "page_not_found") throw new PageNotFoundError(context.pageId ?? "unknown");
  if (code === "page_trashed") {
    throw new PageTrashedError(context.pageId ?? "unknown", "cannot edit content of a trashed page");
  }
  if (code === "version_not_found") throw new VersionNotFoundError(context.versionId ?? "unknown");
  if (code === "recovery_not_found") throw new RecoveryNotFoundError(context.pageId ?? "unknown");
  throw new DatabaseError(typeof code === "string" ? code : "Unexpected database error", { cause: code });
}

interface RestoreResultDto {
  page: unknown;
  contentJson: string;
  contentSchemaVersion: number;
  restoredVersionId: string;
  beforeRestoreVersionId: string;
}

function parseRestoreResult(dto: RestoreResultDto): RestoreResult {
  return {
    page: parsePageRow(dto.page),
    contentJson: dto.contentJson,
    contentSchemaVersion: dto.contentSchemaVersion,
    restoredVersionId: dto.restoredVersionId,
    beforeRestoreVersionId: dto.beforeRestoreVersionId,
  };
}

/** Production implementation: invokes the Rust transactional commands in `src-tauri/src/db.rs`. */
export function createTauriVersionRecoveryOperations(): VersionRecoveryOperations {
  return {
    async savePageContentVersioned(input) {
      try {
        const dto = await invoke<unknown>("save_page_content_versioned", {
          input: {
            pageId: input.pageId,
            contentJson: input.contentJson,
            contentSchemaVersion: input.contentSchemaVersion,
            plainText: input.plainText,
            editorSessionId: input.editorSessionId,
          },
        });
        return dto as SavePageContentVersionedResult;
      } catch (error) {
        mapCommandError(error, { pageId: input.pageId });
      }
    },
    async createManualVersion(input) {
      try {
        const row = await invoke<unknown>("create_manual_version", {
          input: { pageId: input.pageId, label: input.label },
        });
        return rowToPageVersion(parseVersionRow(row));
      } catch (error) {
        mapCommandError(error, { pageId: input.pageId });
      }
    },
    async restorePageVersion(pageId, versionId) {
      try {
        const dto = await invoke<RestoreResultDto>("restore_page_version", { pageId, versionId });
        return parseRestoreResult(dto);
      } catch (error) {
        mapCommandError(error, { pageId, versionId });
      }
    },
    async restoreRecoveryDraft(pageId) {
      try {
        const dto = await invoke<RestoreResultDto>("restore_recovery_draft", { pageId });
        return parseRestoreResult(dto);
      } catch (error) {
        mapCommandError(error, { pageId });
      }
    },
  };
}

async function fetchPageRow(driver: SqlDriver, id: string): Promise<PageRow | undefined> {
  const rows = await driver.select<unknown>("SELECT * FROM pages WHERE id = ?", [id]);
  const row = rows[0];
  return row === undefined ? undefined : parsePageRow(row);
}

async function fetchLatestVersion(driver: SqlDriver, pageId: string): Promise<PageVersion | undefined> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM page_versions WHERE page_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    [pageId],
  );
  const row = rows[0];
  return row === undefined ? undefined : rowToPageVersion(parseVersionRow(row));
}

function secondsBetween(earlierIso: string, laterIso: string): number {
  return (new Date(laterIso).getTime() - new Date(earlierIso).getTime()) / 1000;
}

interface InsertVersionInput {
  pageId: string;
  title: string;
  contentJson: string;
  contentSchemaVersion: number;
  contentHash: string;
  source: string;
  label: string | null;
  createdByAction: string | null;
}

async function insertVersion(driver: SqlDriver, input: InsertVersionInput): Promise<string> {
  const id = generateId();
  const now = nowIso();
  await driver.execute(
    `INSERT INTO page_versions (id, page_id, title, content_json, content_schema_version, content_hash, source, label, created_at, created_by_action)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.pageId,
      input.title,
      input.contentJson,
      input.contentSchemaVersion,
      input.contentHash,
      input.source,
      input.label,
      now,
      input.createdByAction,
    ],
  );
  return id;
}

async function pruneAutomaticVersions(driver: SqlDriver, pageId: string): Promise<void> {
  await driver.execute(
    `DELETE FROM page_versions
     WHERE page_id = ? AND source = 'automatic'
     AND id NOT IN (
       SELECT id FROM page_versions
       WHERE page_id = ? AND source = 'automatic'
       ORDER BY created_at DESC, id DESC
       LIMIT ?
     )`,
    [pageId, pageId, MAX_AUTOMATIC_VERSIONS_PER_PAGE],
  );
}

async function fetchCurrentState(
  driver: SqlDriver,
  pageId: string,
): Promise<{ title: string; contentJson: string; contentSchemaVersion: number; isTrashed: boolean } | undefined> {
  const rows = await driver.select<{
    title: string;
    content_json: string;
    schema_version: number;
    is_trashed: number;
  }>(
    `SELECT p.title AS title, c.content_json AS content_json, c.schema_version AS schema_version, p.is_trashed AS is_trashed
     FROM pages p JOIN page_contents c ON c.page_id = p.id
     WHERE p.id = ?`,
    [pageId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    title: row.title,
    contentJson: row.content_json,
    contentSchemaVersion: row.schema_version,
    isTrashed: row.is_trashed === 1,
  };
}

/**
 * Fallback implementation used wherever no real Tauri runtime is
 * available (every Vitest repository test) and as
 * `createVersionRepository`'s default, mirroring
 * `createSqlDriverAtomicPageOperations`. Reproduces the same
 * dedup/cooldown/retention/restore logic `src-tauri/src/db.rs`
 * implements, against `NodeSqliteDriver`'s single unshared connection.
 */
export function createSqlDriverVersionRecoveryOperations(driver: SqlDriver): VersionRecoveryOperations {
  return {
    savePageContentVersioned(input) {
      return withTransaction(driver, async () => {
        const current = await fetchCurrentState(driver, input.pageId);
        if (!current) throw new PageNotFoundError(input.pageId);
        if (current.isTrashed) {
          throw new PageTrashedError(input.pageId, "cannot edit content of a trashed page");
        }

        const now = nowIso();
        await driver.execute(
          `UPDATE page_contents SET schema_version = ?, content_json = ?, plain_text = ?, updated_at = ? WHERE page_id = ?`,
          [input.contentSchemaVersion, input.contentJson, input.plainText, now, input.pageId],
        );

        const contentHash = await computeVersionHash(
          current.title,
          input.contentJson,
          input.contentSchemaVersion,
        );
        const latest = await fetchLatestVersion(driver, input.pageId);
        const isDuplicate =
          latest !== undefined && latest.contentHash === contentHash && latest.title === current.title;
        const cooldownActive =
          latest !== undefined &&
          secondsBetween(latest.createdAt, now) < AUTOMATIC_VERSION_COOLDOWN_SECONDS;

        let versionId: string | null = null;
        if (!isDuplicate && !cooldownActive) {
          versionId = await insertVersion(driver, {
            pageId: input.pageId,
            title: current.title,
            contentJson: input.contentJson,
            contentSchemaVersion: input.contentSchemaVersion,
            contentHash,
            source: "automatic",
            label: null,
            createdByAction: null,
          });
          await pruneAutomaticVersions(driver, input.pageId);
        }

        await driver.execute(
          "DELETE FROM page_recovery_drafts WHERE page_id = ? AND editor_session_id = ?",
          [input.pageId, input.editorSessionId],
        );

        return {
          pageId: input.pageId,
          updatedAt: now,
          versionCreated: versionId !== null,
          versionId,
        };
      });
    },

    createManualVersion(input) {
      return withTransaction(driver, async () => {
        const current = await fetchCurrentState(driver, input.pageId);
        if (!current) throw new PageNotFoundError(input.pageId);

        const label = input.label?.trim();
        const normalizedLabel = label && label.length > 0 ? label : null;
        if (normalizedLabel && normalizedLabel.length > MAX_VERSION_LABEL_LENGTH) {
          throw new DatabaseError("Version label too long");
        }

        const contentHash = await computeVersionHash(
          current.title,
          current.contentJson,
          current.contentSchemaVersion,
        );
        const latest = await fetchLatestVersion(driver, input.pageId);
        const isDuplicate =
          latest !== undefined && latest.contentHash === contentHash && latest.title === current.title;

        if (isDuplicate && !normalizedLabel) {
          return latest as PageVersion;
        }

        const id = await insertVersion(driver, {
          pageId: input.pageId,
          title: current.title,
          contentJson: current.contentJson,
          contentSchemaVersion: current.contentSchemaVersion,
          contentHash,
          source: "manual",
          label: normalizedLabel,
          createdByAction: null,
        });
        const rows = await driver.select<unknown>("SELECT * FROM page_versions WHERE id = ?", [id]);
        return rowToPageVersion(parseVersionRow(rows[0]));
      });
    },

    restorePageVersion(pageId, versionId) {
      return withTransaction(driver, async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM page_versions WHERE id = ? AND page_id = ?",
          [versionId, pageId],
        );
        const targetRow = rows[0];
        if (!targetRow) throw new VersionNotFoundError(versionId);
        const target = rowToPageVersion(parseVersionRow(targetRow));

        const current = await fetchCurrentState(driver, pageId);
        if (!current) throw new PageNotFoundError(pageId);

        const beforeHash = await computeVersionHash(
          current.title,
          current.contentJson,
          current.contentSchemaVersion,
        );
        const beforeRestoreVersionId = await insertVersion(driver, {
          pageId,
          title: current.title,
          contentJson: current.contentJson,
          contentSchemaVersion: current.contentSchemaVersion,
          contentHash: beforeHash,
          source: "before_restore",
          label: null,
          createdByAction: "restore_page_version",
        });

        const now = nowIso();
        await driver.execute("UPDATE pages SET title = ?, updated_at = ? WHERE id = ?", [
          target.title,
          now,
          pageId,
        ]);
        await driver.execute(
          "UPDATE page_contents SET content_json = ?, schema_version = ?, updated_at = ? WHERE page_id = ?",
          [target.contentJson, target.contentSchemaVersion, now, pageId],
        );
        await driver.execute("DELETE FROM page_recovery_drafts WHERE page_id = ?", [pageId]);

        const page = await fetchPageRow(driver, pageId);
        if (!page) throw new PageNotFoundError(pageId);

        return {
          page,
          contentJson: target.contentJson,
          contentSchemaVersion: target.contentSchemaVersion,
          restoredVersionId: target.id,
          beforeRestoreVersionId,
        };
      });
    },

    restoreRecoveryDraft(pageId) {
      return withTransaction(driver, async () => {
        const draftRows = await driver.select<{
          title: string;
          content_json: string;
          content_schema_version: number;
          content_hash: string;
        }>(
          "SELECT title, content_json, content_schema_version, content_hash FROM page_recovery_drafts WHERE page_id = ?",
          [pageId],
        );
        const draft = draftRows[0];
        if (!draft) throw new RecoveryNotFoundError(pageId);

        const current = await fetchCurrentState(driver, pageId);
        if (!current) throw new PageNotFoundError(pageId);

        const beforeHash = await computeVersionHash(
          current.title,
          current.contentJson,
          current.contentSchemaVersion,
        );
        const beforeRestoreVersionId = await insertVersion(driver, {
          pageId,
          title: current.title,
          contentJson: current.contentJson,
          contentSchemaVersion: current.contentSchemaVersion,
          contentHash: beforeHash,
          source: "before_restore",
          label: null,
          createdByAction: "restore_recovery_draft",
        });

        const now = nowIso();
        await driver.execute("UPDATE pages SET title = ?, updated_at = ? WHERE id = ?", [
          draft.title,
          now,
          pageId,
        ]);
        await driver.execute(
          "UPDATE page_contents SET content_json = ?, schema_version = ?, updated_at = ? WHERE page_id = ?",
          [draft.content_json, draft.content_schema_version, now, pageId],
        );
        const recoveredVersionId = await insertVersion(driver, {
          pageId,
          title: draft.title,
          contentJson: draft.content_json,
          contentSchemaVersion: draft.content_schema_version,
          contentHash: draft.content_hash,
          source: "recovered",
          label: null,
          createdByAction: "restore_recovery_draft",
        });
        await driver.execute("DELETE FROM page_recovery_drafts WHERE page_id = ?", [pageId]);

        const page = await fetchPageRow(driver, pageId);
        if (!page) throw new PageNotFoundError(pageId);

        return {
          page,
          contentJson: draft.content_json,
          contentSchemaVersion: draft.content_schema_version,
          restoredVersionId: recoveredVersionId,
          beforeRestoreVersionId,
        };
      });
    },
  };
}

export { PAGE_CONTENT_SCHEMA_VERSION };
