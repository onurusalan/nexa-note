import { z } from "zod";
import { isoTimestampSchema, uuidSchema } from "./common";

/** See migration 0005's doc comment for what produces each source value. */
export const versionSourceSchema = z.enum(["automatic", "manual", "before_restore", "recovered"]);
export type VersionSource = z.infer<typeof versionSourceSchema>;

export const MAX_VERSION_LABEL_LENGTH = 120;

/** Raw `page_versions` row shape as returned by the SQL driver / Rust command. */
export const pageVersionRowSchema = z.object({
  id: uuidSchema,
  page_id: uuidSchema,
  title: z.string(),
  content_json: z.string(),
  content_schema_version: z.number().int(),
  content_hash: z.string().length(64),
  source: versionSourceSchema,
  label: z.string().max(MAX_VERSION_LABEL_LENGTH).nullable(),
  created_at: isoTimestampSchema,
  created_by_action: z.string().nullable(),
});
export type PageVersionRow = z.infer<typeof pageVersionRowSchema>;

export interface PageVersion {
  id: string;
  pageId: string;
  title: string;
  contentJson: string;
  contentSchemaVersion: number;
  contentHash: string;
  source: VersionSource;
  label: string | null;
  createdAt: string;
  createdByAction: string | null;
}

export function rowToPageVersion(row: PageVersionRow): PageVersion {
  return {
    id: row.id,
    pageId: row.page_id,
    title: row.title,
    contentJson: row.content_json,
    contentSchemaVersion: row.content_schema_version,
    contentHash: row.content_hash,
    source: row.source,
    label: row.label,
    createdAt: row.created_at,
    createdByAction: row.created_by_action,
  };
}

/** Raw `page_recovery_drafts` row shape. */
export const recoveryDraftRowSchema = z.object({
  page_id: uuidSchema,
  title: z.string(),
  content_json: z.string(),
  content_schema_version: z.number().int(),
  content_hash: z.string().length(64),
  editor_session_id: z.string(),
  updated_at: isoTimestampSchema,
  base_saved_hash: z.string().length(64).nullable(),
});
export type RecoveryDraftRow = z.infer<typeof recoveryDraftRowSchema>;

export interface RecoveryDraft {
  pageId: string;
  title: string;
  contentJson: string;
  contentSchemaVersion: number;
  contentHash: string;
  editorSessionId: string;
  updatedAt: string;
  baseSavedHash: string | null;
}

export function rowToRecoveryDraft(row: RecoveryDraftRow): RecoveryDraft {
  return {
    pageId: row.page_id,
    title: row.title,
    contentJson: row.content_json,
    contentSchemaVersion: row.content_schema_version,
    contentHash: row.content_hash,
    editorSessionId: row.editor_session_id,
    updatedAt: row.updated_at,
    baseSavedHash: row.base_saved_hash,
  };
}

/**
 * A recovery draft is only worth surfacing to the user when its content
 * hash differs from the page's current canonical content hash — an
 * identical draft (e.g. left over from a session that in fact saved
 * successfully right before closing) is silently ignored rather than
 * shown as "recoverable". See docs/BACKUP_AND_RECOVERY.md "Recovery
 * Detection".
 */
export function isRecoveryDraftMeaningfullyDifferent(
  draft: RecoveryDraft,
  canonicalContentHash: string,
): boolean {
  return draft.contentHash !== canonicalContentHash;
}

export const backupStatusSchema = z.enum(["creating", "ready", "invalid", "failed", "restored"]);
export type BackupStatus = z.infer<typeof backupStatusSchema>;

export const backupTriggerSchema = z.enum(["manual", "automatic", "before_restore"]);
export type BackupTrigger = z.infer<typeof backupTriggerSchema>;

/** Raw `backup_records` row shape. */
export const backupRecordRowSchema = z.object({
  id: uuidSchema,
  relative_path: z.string(),
  status: backupStatusSchema,
  database_sha256: z.string().length(64),
  archive_sha256: z.string().length(64).nullable(),
  size_bytes: z.number().int().nonnegative(),
  schema_version: z.number().int(),
  page_count: z.number().int().nonnegative(),
  attachment_count: z.number().int().nonnegative(),
  created_at: isoTimestampSchema,
  verified_at: isoTimestampSchema.nullable(),
  failure_reason_code: z.string().nullable(),
  trigger: backupTriggerSchema,
});
export type BackupRecordRow = z.infer<typeof backupRecordRowSchema>;

export interface BackupRecord {
  id: string;
  status: BackupStatus;
  sizeBytes: number;
  schemaVersion: number;
  pageCount: number;
  attachmentCount: number;
  createdAt: string;
  verifiedAt: string | null;
  failureReasonCode: string | null;
  trigger: BackupTrigger;
  // Deliberately no `relativePath`/`databaseSha256`/`archiveSha256` here —
  // these are internal-only fields never rendered in the UI (see
  // docs/BACKUP_AND_RECOVERY.md "Backup List UI"). Use `rowToBackupRecord`
  // only for the repository layer; UI code consumes this narrower type.
}

export function rowToBackupRecord(row: BackupRecordRow): BackupRecord {
  return {
    id: row.id,
    status: row.status,
    sizeBytes: row.size_bytes,
    schemaVersion: row.schema_version,
    pageCount: row.page_count,
    attachmentCount: row.attachment_count,
    createdAt: row.created_at,
    verifiedAt: row.verified_at,
    failureReasonCode: row.failure_reason_code,
    trigger: row.trigger,
  };
}

/**
 * Shape returned by the Rust backup commands (`src-tauri/src/backup.rs`'s
 * `BackupRecordDto`, `#[serde(rename_all = "camelCase")]`) — deliberately
 * narrower than {@link backupRecordRowSchema}: it never includes
 * `relativePath`/`databaseSha256`/`archiveSha256`, since those internal
 * fields never cross the IPC boundary (see `BackupRecordDto`'s own doc
 * comment). There is no `SqlDriver`-backed path for backups, so this is
 * the only schema `backupRepository.ts` needs.
 */
export const backupRecordDtoSchema = z.object({
  id: uuidSchema,
  status: backupStatusSchema,
  sizeBytes: z.number().int().nonnegative(),
  schemaVersion: z.number().int(),
  pageCount: z.number().int().nonnegative(),
  attachmentCount: z.number().int().nonnegative(),
  createdAt: isoTimestampSchema,
  verifiedAt: isoTimestampSchema.nullable(),
  failureReasonCode: z.string().nullable(),
  trigger: backupTriggerSchema,
});
export type BackupRecordDto = z.infer<typeof backupRecordDtoSchema>;

export function dtoToBackupRecord(dto: BackupRecordDto): BackupRecord {
  return {
    id: dto.id,
    status: dto.status,
    sizeBytes: dto.sizeBytes,
    schemaVersion: dto.schemaVersion,
    pageCount: dto.pageCount,
    attachmentCount: dto.attachmentCount,
    createdAt: dto.createdAt,
    verifiedAt: dto.verifiedAt,
    failureReasonCode: dto.failureReasonCode,
    trigger: dto.trigger,
  };
}
