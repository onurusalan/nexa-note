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

/** `application/pdf` only — see docs/PDF_ARCHITECTURE.md "PDF Validation". */
export const PDF_MIME_TYPE = "application/pdf" as const;

/** Conservative generic-file allow-list — see docs/PDF_ARCHITECTURE.md "Supported Generic File Formats". */
export const ALLOWED_GENERIC_FILE_MIME_TYPES = [
  "text/plain",
  "text/markdown",
  "application/json",
  "text/csv",
  "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
] as const;
export type AllowedGenericFileMimeType = (typeof ALLOWED_GENERIC_FILE_MIME_TYPES)[number];

/**
 * Real, container-signature-verified audio MIME types NexaNote accepts —
 * see docs/AUDIO_NOTES_ARCHITECTURE.md "Supported Audio Formats". MP3 is
 * deliberately excluded: unlike WAV (trivial RIFF header parse) and M4A
 * (macOS's own native recording/playback format, `ftyp` box signature),
 * validating an MP3 frame stream correctly would need a real frame-sync
 * parser, and this session had no way to verify decode/playback in a
 * packaged macOS build — the conservative choice per the architecture
 * doc's own "only enable formats actually validated" guidance.
 */
export const ALLOWED_AUDIO_MIME_TYPES = ["audio/mp4", "audio/wav"] as const;
export type AllowedAudioMimeType = (typeof ALLOWED_AUDIO_MIME_TYPES)[number];

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  PDF_MIME_TYPE,
  ...ALLOWED_GENERIC_FILE_MIME_TYPES,
  ...ALLOWED_AUDIO_MIME_TYPES,
] as const;
export type AllowedAttachmentMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export const imageMimeTypeSchema = z.enum(ALLOWED_IMAGE_MIME_TYPES);
export const attachmentMimeTypeSchema = z.enum(ALLOWED_ATTACHMENT_MIME_TYPES);

/** 25 MB. See docs/ATTACHMENT_ARCHITECTURE.md "Size and Dimension Limits" — mirrors `MAX_IMAGE_SIZE_BYTES` in `src-tauri/src/attachments.rs`; kept in sync manually (small, stable constant, not worth a shared codegen step). */
export const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 20_000;
export const MAX_IMAGE_TOTAL_PIXELS = 100_000_000;
/** 150 MB. Mirrors `MAX_PDF_SIZE_BYTES` in `src-tauri/src/attachments.rs`. See docs/PDF_ARCHITECTURE.md "Size Limits". */
export const MAX_PDF_SIZE_BYTES = 150 * 1024 * 1024;
/** 100 MB. Mirrors `MAX_GENERIC_FILE_SIZE_BYTES` in `src-tauri/src/attachments.rs`. See docs/PDF_ARCHITECTURE.md "Size Limits". */
export const MAX_GENERIC_FILE_SIZE_BYTES = 100 * 1024 * 1024;
/** 500 MB. Mirrors `MAX_AUDIO_SIZE_BYTES` in `src-tauri/src/attachments.rs`. See docs/AUDIO_NOTES_ARCHITECTURE.md "Recording and Import Limits". */
export const MAX_AUDIO_SIZE_BYTES = 500 * 1024 * 1024;
/** Four hours — the recorder UI's own hard stop; the import size limit above is what the Rust layer actually enforces for any audio file regardless of source. */
export const MAX_RECORDING_DURATION_MS = 4 * 60 * 60 * 1000;

/** Mirrors `AttachmentKind` in `src-tauri/src/attachments.rs` and the `kind` CHECK constraint added by migration 0006. */
export const ATTACHMENT_KINDS = ["image", "pdf", "generic_file", "audio"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export const attachmentKindSchema = z.enum(ATTACHMENT_KINDS);

/** A stored, deduplicated attachment's metadata row (image, PDF, or generic file). */
export interface Attachment {
  id: string;
  pageId: string;
  kind: AttachmentKind;
  originalName: string;
  relativePath: string;
  mimeType: AllowedAttachmentMimeType;
  sizeBytes: number;
  sha256: string;
  /** Present only when `kind === "image"`. */
  width: number | null;
  /** Present only when `kind === "image"`. */
  height: number | null;
  /** PDF page count. Never populated by the import pipeline in this phase — see docs/PDF_ARCHITECTURE.md "Page Count". Reserved for a future backfill. */
  pageCount: number | null;
  /** Present only when `kind === "audio"`, and even then only when reliably known — see migration 0006's doc comment. */
  durationMs: number | null;
  audioCodec: string | null;
  sampleRateHz: number | null;
  channelCount: number | null;
  createdAt: string;
  updatedAt: string;
  detachedAt: string | null;
}

export interface CreateAttachmentInput {
  pageId: string;
  kind: AttachmentKind;
  originalName: string;
  relativePath: string;
  mimeType: AllowedAttachmentMimeType;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  pageCount: number | null;
  durationMs: number | null;
  audioCodec: string | null;
  sampleRateHz: number | null;
  channelCount: number | null;
}

/** Raw `attachments` row shape as returned by the SQL driver, matching migration 0006's schema. */
export const attachmentRowSchema = z.object({
  id: uuidSchema,
  page_id: uuidSchema,
  kind: attachmentKindSchema,
  original_name: z.string(),
  relative_path: z.string(),
  mime_type: attachmentMimeTypeSchema,
  size_bytes: z.number().int().positive(),
  sha256: z.string().length(64),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  page_count: z.number().int().positive().nullable(),
  duration_ms: z.number().int().nonnegative().nullable(),
  audio_codec: z.string().nullable(),
  sample_rate_hz: z.number().int().positive().nullable(),
  channel_count: z.number().int().positive().nullable(),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
  detached_at: isoTimestampSchema.nullable(),
});
export type AttachmentRow = z.infer<typeof attachmentRowSchema>;

export function rowToAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    pageId: row.page_id,
    kind: row.kind,
    originalName: row.original_name,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    width: row.width,
    height: row.height,
    pageCount: row.page_count,
    durationMs: row.duration_ms,
    audioCodec: row.audio_codec,
    sampleRateHz: row.sample_rate_hz,
    channelCount: row.channel_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    detachedAt: row.detached_at,
  };
}
