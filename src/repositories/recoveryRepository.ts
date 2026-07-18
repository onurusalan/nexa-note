import type { SqlDriver } from "../db/sqlDriver";
import { nowIso } from "../domain/common";
import { AppError, DatabaseError } from "../domain/errors";
import type { EditorBlock } from "../domain/pageContent";
import { PAGE_CONTENT_SCHEMA_VERSION } from "../domain/page";
import { recoveryDraftRowSchema, rowToRecoveryDraft, type RecoveryDraft } from "../domain/version";
import { serializeBlocks } from "../lib/pageContentCodec";
import { computeVersionHash } from "../lib/versionHash";
import type { RestoreResult, VersionRecoveryOperations } from "../db/versionRecoveryOperations";
import { createSqlDriverVersionRecoveryOperations } from "../db/versionRecoveryOperations";

export interface UpsertRecoveryDraftInput {
  pageId: string;
  title: string;
  blocks: EditorBlock[];
  editorSessionId: string;
  /** The canonical content hash this draft was edited on top of, so recovery detection can distinguish "still matches what's saved" from a genuinely different draft. */
  baseSavedHash: string | null;
}

export interface RecoveryRepository {
  /** `null` if the page has no recovery draft. */
  getDraft(pageId: string): Promise<RecoveryDraft | null>;
  /** Upserts (single row per page) — see docs/BACKUP_AND_RECOVERY.md "Recovery Draft Write Policy". */
  upsertDraft(input: UpsertRecoveryDraftInput): Promise<void>;
  /** Deletes only the draft row; never touches canonical content, versions, or attachments. */
  discardDraft(pageId: string): Promise<void>;
  /** Atomically promotes the draft to canonical content — see `VersionRecoveryOperations.restoreRecoveryDraft`. */
  restoreDraft(pageId: string): Promise<RestoreResult>;
}

function parseDraftRow(row: unknown): RecoveryDraft {
  const result = recoveryDraftRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page_recovery_drafts row returned by the database", {
      cause: result.error,
    });
  }
  return rowToRecoveryDraft(result.data);
}

async function getDraftImpl(driver: SqlDriver, pageId: string): Promise<RecoveryDraft | null> {
  const rows = await driver.select<unknown>("SELECT * FROM page_recovery_drafts WHERE page_id = ?", [
    pageId,
  ]);
  const row = rows[0];
  return row === undefined ? null : parseDraftRow(row);
}

async function upsertDraftImpl(driver: SqlDriver, input: UpsertRecoveryDraftInput): Promise<void> {
  const contentJson = serializeBlocks(input.blocks);
  const contentHash = await computeVersionHash(input.title, contentJson, PAGE_CONTENT_SCHEMA_VERSION);
  const now = nowIso();
  await driver.execute(
    `INSERT INTO page_recovery_drafts (page_id, title, content_json, content_schema_version, content_hash, editor_session_id, updated_at, base_saved_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(page_id) DO UPDATE SET
       title = excluded.title,
       content_json = excluded.content_json,
       content_schema_version = excluded.content_schema_version,
       content_hash = excluded.content_hash,
       editor_session_id = excluded.editor_session_id,
       updated_at = excluded.updated_at,
       base_saved_hash = excluded.base_saved_hash`,
    [
      input.pageId,
      input.title,
      contentJson,
      PAGE_CONTENT_SCHEMA_VERSION,
      contentHash,
      input.editorSessionId,
      now,
      input.baseSavedHash,
    ],
  );
}

async function discardDraftImpl(driver: SqlDriver, pageId: string): Promise<void> {
  await driver.execute("DELETE FROM page_recovery_drafts WHERE page_id = ?", [pageId]);
}

async function withErrorWrapping<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new DatabaseError("Unexpected database error", { cause: error });
  }
}

/** Mirrors `createVersionRepository` — see that file's doc comment for the `atomicOps` default-argument pattern. */
export function createRecoveryRepository(
  driver: SqlDriver,
  atomicOps: VersionRecoveryOperations = createSqlDriverVersionRecoveryOperations(driver),
): RecoveryRepository {
  return {
    getDraft: (pageId) => withErrorWrapping(() => getDraftImpl(driver, pageId)),
    upsertDraft: (input) => withErrorWrapping(() => upsertDraftImpl(driver, input)),
    discardDraft: (pageId) => withErrorWrapping(() => discardDraftImpl(driver, pageId)),
    restoreDraft: (pageId) => withErrorWrapping(() => atomicOps.restoreRecoveryDraft(pageId)),
  };
}
