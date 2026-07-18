import { z } from "zod";
import { isoTimestampSchema, uuidSchema } from "./common";

/** Real, decoded-content-verified image MIME types NexaNote accepts — see docs/ATTACHMENT_ARCHITECTURE.md "Allowed Image Formats". */
export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const imageMimeTypeSchema = z.enum(ALLOWED_IMAGE_MIME_TYPES);

/** 25 MB. See docs/ATTACHMENT_ARCHITECTURE.md "Size and Dimension Limits" — mirrors `MAX_FILE_SIZE_BYTES` in `src-tauri/src/attachments.rs`; kept in sync manually (small, stable constant, not worth a shared codegen step). */
export const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 20_000;
export const MAX_IMAGE_TOTAL_PIXELS = 100_000_000;

/** A stored, deduplicated image attachment's metadata row. */
export interface Attachment {
  id: string;
  pageId: string;
  originalName: string;
  relativePath: string;
  mimeType: AllowedImageMimeType;
  sizeBytes: number;
  sha256: string;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
  detachedAt: string | null;
}

export interface CreateAttachmentInput {
  pageId: string;
  originalName: string;
  relativePath: string;
  mimeType: AllowedImageMimeType;
  sizeBytes: number;
  sha256: string;
  width: number;
  height: number;
}

/** Raw `attachments` row shape as returned by the SQL driver. */
export const attachmentRowSchema = z.object({
  id: uuidSchema,
  page_id: uuidSchema,
  original_name: z.string(),
  relative_path: z.string(),
  mime_type: imageMimeTypeSchema,
  size_bytes: z.number().int().positive(),
  sha256: z.string().length(64),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
  detached_at: isoTimestampSchema.nullable(),
});
export type AttachmentRow = z.infer<typeof attachmentRowSchema>;

export function rowToAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    pageId: row.page_id,
    originalName: row.original_name,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    detachedAt: row.detached_at,
  };
}
