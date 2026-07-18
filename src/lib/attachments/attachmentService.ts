import { invoke } from "@tauri-apps/api/core";
import type { AttachmentRepository } from "../../repositories/attachmentRepository";
import { createAttachmentUri } from "../attachmentUri";
import {
  AttachmentDatabaseFailureError,
  AttachmentPermissionFailureError,
  AttachmentWriteFailureError,
  AudioTooLargeError,
  FileTooLargeError,
  ImageTooLargeError,
  InvalidAudioError,
  InvalidImageError,
  InvalidPdfError,
  PdfTooLargeError,
  UnsupportedAudioTypeError,
  UnsupportedFileTypeError,
  UnsupportedImageTypeError,
} from "../../domain/errors";
import {
  MAX_AUDIO_SIZE_BYTES,
  MAX_GENERIC_FILE_SIZE_BYTES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_PDF_SIZE_BYTES,
  type AllowedAttachmentMimeType,
  type Attachment,
  type AttachmentKind,
} from "../../domain/attachment";

/** Matches `AttachmentImportResult` in `src-tauri/src/attachments.rs` (serde `camelCase`). `kind` mirrors `AttachmentKind`'s `#[serde(rename_all = "snake_case")]` output (`"image" | "pdf" | "generic_file" | "audio"`). */
interface RustAttachmentImportResult {
  kind: AttachmentKind;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  audioCodec: string | null;
  sampleRateHz: number | null;
  channelCount: number | null;
  originalName?: string | null;
}

export interface ImportedAttachment {
  attachment: Attachment;
  /** `nexanote://attachment/<id>` — this, not a resolved display URL, is what callers should store in block content. */
  uri: string;
}

/**
 * Client-side pre-check only — fails fast with a clear error before
 * spending time reading/transferring bytes the Rust import command would
 * reject anyway. Rust re-validates every one of these independently (real
 * content sniffing decides the actual `kind`, not this guess) and is the
 * true authority; this only avoids a slow round-trip for the common case
 * of an obviously-oversized file. Uses the largest of the four limits
 * (`MAX_AUDIO_SIZE_BYTES`) since the *real* kind isn't known client-side yet.
 */
function assertNotObviouslyOversized(file: File): void {
  if (file.size === 0) {
    throw new UnsupportedFileTypeError("file is empty");
  }
  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    throw new FileTooLargeError(file.size, MAX_AUDIO_SIZE_BYTES);
  }
}

/** Maps the Rust command's plain string error codes (see `attachments.rs`) to typed domain errors — never surfaced to the UI verbatim. */
function mapImportError(raw: unknown, fileSizeBytes: number): Error {
  const code = typeof raw === "string" ? raw : String(raw);
  switch (code) {
    case "image_too_large":
      return new ImageTooLargeError(fileSizeBytes, MAX_IMAGE_SIZE_BYTES);
    case "unsupported_image_type":
      return new UnsupportedImageTypeError("file content is not a supported image format");
    case "invalid_image":
      return new InvalidImageError("file could not be decoded as a valid image");
    case "pdf_too_large":
      return new PdfTooLargeError(fileSizeBytes, MAX_PDF_SIZE_BYTES);
    case "invalid_pdf":
      return new InvalidPdfError("file does not have a valid PDF signature");
    case "file_too_large":
      return new FileTooLargeError(fileSizeBytes, MAX_GENERIC_FILE_SIZE_BYTES);
    case "unsupported_file_type":
      return new UnsupportedFileTypeError("file content is not a supported type");
    case "audio_too_large":
      return new AudioTooLargeError(fileSizeBytes, MAX_AUDIO_SIZE_BYTES);
    case "unsupported_audio_type":
      return new UnsupportedAudioTypeError("file content is not a supported audio format");
    case "invalid_audio":
      return new InvalidAudioError("file could not be validated as audio");
    case "invalid_file":
      return new UnsupportedFileTypeError("file is empty or could not be read");
    case "attachment_permission_failure":
      return new AttachmentPermissionFailureError(code);
    case "attachment_write_failure":
    default:
      return new AttachmentWriteFailureError(code);
  }
}

/**
 * The single unified import pipeline used by every source of a new
 * attachment — image, PDF, or generic file (BlockNote's `uploadFile`
 * callback, drag-and-drop, clipboard paste, slash-menu file pickers,
 * Replace — see docs/ATTACHMENT_ARCHITECTURE.md "Import Pipeline" and
 * docs/PDF_ARCHITECTURE.md). Every source already hands this a standard
 * browser `File`; this function reads its bytes, sends them to the Rust
 * `import_attachment_from_bytes` command (which sniffs real content to
 * decide the attachment `kind`, validates it, hashes, and stores it — see
 * `src-tauri/src/attachments.rs`), records the resulting metadata via the
 * attachment repository, and returns a stable `nexanote://attachment/<id>`
 * URI. The returned `kind` (not the file's extension or the caller's
 * assumption) determines what block type a caller should insert.
 */
export async function importAttachmentFile(
  file: File,
  pageId: string,
  repository: AttachmentRepository,
): Promise<ImportedAttachment> {
  assertNotObviouslyOversized(file);

  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));

  let imported: RustAttachmentImportResult;
  try {
    imported = await invoke<RustAttachmentImportResult>("import_attachment_from_bytes", {
      bytes,
      originalName: file.name || null,
    });
  } catch (error) {
    throw mapImportError(error, file.size);
  }

  try {
    const attachment = await repository.createAttachment({
      pageId,
      kind: imported.kind,
      originalName: imported.originalName ?? file.name ?? "attachment",
      relativePath: imported.relativePath,
      mimeType: imported.mimeType as AllowedAttachmentMimeType,
      sizeBytes: imported.sizeBytes,
      sha256: imported.sha256,
      width: imported.width,
      height: imported.height,
      pageCount: null,
      durationMs: imported.durationMs,
      audioCodec: imported.audioCodec,
      sampleRateHz: imported.sampleRateHz,
      channelCount: imported.channelCount,
    });
    return { attachment, uri: createAttachmentUri(attachment.id) };
  } catch (error) {
    // The physical file written by Rust is intentionally left in place —
    // see docs/ATTACHMENT_ARCHITECTURE.md "Import Failure and Rollback":
    // it's either a brand-new hash-named file with no row referencing it
    // yet (harmless; a future retry can still reference it), or an
    // existing deduplicated file other attachment rows already depend on
    // (never safe to remove here).
    if (error instanceof AttachmentDatabaseFailureError) throw error;
    throw new AttachmentDatabaseFailureError("Could not save attachment metadata", {
      cause: error,
    });
  }
}
