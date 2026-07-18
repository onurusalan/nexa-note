import type { AttachmentRepository } from "../../src/repositories/attachmentRepository";
import type { Attachment, CreateAttachmentInput } from "../../src/domain/attachment";
import { AttachmentNotFoundError } from "../../src/domain/errors";
import { registerFakeAttachmentPath } from "./fakeTauriInternals";

/** In-memory `AttachmentRepository` for the Playwright browser fixture — mirrors the real repository's contract without SQLite. */
export function createInMemoryAttachmentRepository(): AttachmentRepository {
  const rows = new Map<string, Attachment>();
  let counter = 0;

  return {
    async createAttachment(input: CreateAttachmentInput): Promise<Attachment> {
      counter += 1;
      const now = new Date().toISOString();
      const attachment: Attachment = {
        id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
        pageId: input.pageId,
        kind: input.kind,
        originalName: input.originalName,
        relativePath: input.relativePath,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        sha256: input.sha256,
        width: input.width,
        height: input.height,
        pageCount: input.pageCount,
        durationMs: input.durationMs,
        audioCodec: input.audioCodec,
        sampleRateHz: input.sampleRateHz,
        channelCount: input.channelCount,
        createdAt: now,
        updatedAt: now,
        detachedAt: null,
      };
      rows.set(attachment.id, attachment);
      registerFakeAttachmentPath(attachment.id, attachment.relativePath);
      return attachment;
    },
    async getAttachmentById(id: string): Promise<Attachment> {
      const row = rows.get(id);
      if (!row) throw new AttachmentNotFoundError(id);
      return row;
    },
    async listAttachmentsForPage(pageId: string): Promise<Attachment[]> {
      return Array.from(rows.values()).filter((a) => a.pageId === pageId);
    },
  };
}
