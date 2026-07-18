import type { SqlDriver } from "../db/sqlDriver";
import { generateId, nowIso } from "../domain/common";
import {
  AppError,
  AttachmentDatabaseFailureError,
  AttachmentNotFoundError,
  ValidationError,
} from "../domain/errors";
import {
  attachmentRowSchema,
  rowToAttachment,
  type Attachment,
  type AttachmentRow,
  type CreateAttachmentInput,
} from "../domain/attachment";

/**
 * Metadata-only repository — mirrors `PageRepository`'s shape and error
 * conventions (see `src/repositories/pageRepository.ts`), but deliberately
 * has no filesystem code at all: physical file I/O lives entirely in
 * `src-tauri/src/attachments.rs`, and resolving a stored attachment into a
 * displayable URL lives in `src/lib/attachmentResolver.ts` (which needs
 * Tauri path APIs unavailable in this module's Node-testable environment).
 * See docs/ATTACHMENT_ARCHITECTURE.md "Attachment Repository".
 */
export interface AttachmentRepository {
  createAttachment(input: CreateAttachmentInput): Promise<Attachment>;
  getAttachmentById(id: string): Promise<Attachment>;
  listAttachmentsForPage(pageId: string): Promise<Attachment[]>;
}

function parseAttachmentRow(row: unknown): AttachmentRow {
  const result = attachmentRowSchema.safeParse(row);
  if (!result.success) {
    throw new AttachmentDatabaseFailureError("Malformed attachment row returned by the database", {
      cause: result.error,
    });
  }
  return result.data;
}

async function fetchAttachmentRow(driver: SqlDriver, id: string): Promise<AttachmentRow | undefined> {
  const rows = await driver.select<unknown>("SELECT * FROM attachments WHERE id = ?", [id]);
  const row = rows[0];
  return row === undefined ? undefined : parseAttachmentRow(row);
}

async function requireAttachment(driver: SqlDriver, id: string): Promise<Attachment> {
  const row = await fetchAttachmentRow(driver, id);
  if (!row) throw new AttachmentNotFoundError(id);
  return rowToAttachment(row);
}

/** Defense in depth: `relative_path` must never be absolute or attempt to climb outside its own tree, even though the only real producer (`src-tauri/src/attachments.rs`) already only ever emits a well-formed hash-sharded relative path. */
function assertRelativePath(relativePath: string): void {
  if (relativePath.startsWith("/") || relativePath.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(relativePath)) {
    throw new ValidationError("Attachment relative path must not be absolute");
  }
  if (relativePath.split(/[\\/]/).includes("..")) {
    throw new ValidationError("Attachment relative path must not contain path traversal segments");
  }
}

async function createAttachmentImpl(
  driver: SqlDriver,
  input: CreateAttachmentInput,
): Promise<Attachment> {
  assertRelativePath(input.relativePath);
  const id = generateId();
  const now = nowIso();
  await driver.execute(
    `INSERT INTO attachments
       (id, page_id, kind, original_name, relative_path, mime_type, size_bytes, sha256, width, height, page_count, duration_ms, audio_codec, sample_rate_hz, channel_count, created_at, updated_at, detached_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    [
      id,
      input.pageId,
      input.kind,
      input.originalName,
      input.relativePath,
      input.mimeType,
      input.sizeBytes,
      input.sha256,
      input.width,
      input.height,
      input.pageCount,
      input.durationMs,
      input.audioCodec,
      input.sampleRateHz,
      input.channelCount,
      now,
      now,
    ],
  );
  return requireAttachment(driver, id);
}

async function listAttachmentsForPageImpl(driver: SqlDriver, pageId: string): Promise<Attachment[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM attachments WHERE page_id = ? ORDER BY created_at ASC",
    [pageId],
  );
  return rows.map((row) => rowToAttachment(parseAttachmentRow(row)));
}

async function withErrorWrapping<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AttachmentDatabaseFailureError("Unexpected database error", { cause: error });
  }
}

/** Never call SQL from React components — this factory + the returned repository object are the only place attachment-related SQL is allowed to live, matching `createPageRepository`. */
export function createAttachmentRepository(driver: SqlDriver): AttachmentRepository {
  return {
    createAttachment: (input) => withErrorWrapping(() => createAttachmentImpl(driver, input)),
    getAttachmentById: (id) => withErrorWrapping(() => requireAttachment(driver, id)),
    listAttachmentsForPage: (pageId) =>
      withErrorWrapping(() => listAttachmentsForPageImpl(driver, pageId)),
  };
}
