import { invoke } from "@tauri-apps/api/core";
import type { AttachmentRepository } from "../../repositories/attachmentRepository";
import { createAttachmentUri } from "../attachmentUri";
import {
  AttachmentDatabaseFailureError,
  AttachmentPermissionFailureError,
  AttachmentWriteFailureError,
  ImageTooLargeError,
  InvalidImageError,
  UnsupportedImageTypeError,
} from "../../domain/errors";
import { MAX_IMAGE_SIZE_BYTES, type AllowedImageMimeType, type Attachment } from "../../domain/attachment";

/** Matches `AttachmentImportResult` in `src-tauri/src/attachments.rs` (serde `camelCase`). */
interface RustAttachmentImportResult {
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number;
  height: number;
  originalName?: string | null;
}

export interface ImportedAttachment {
  attachment: Attachment;
  /** `nexanote://attachment/<id>` — this, not a resolved display URL, is what callers should store in block content. */
  uri: string;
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
    case "attachment_permission_failure":
      return new AttachmentPermissionFailureError(code);
    case "attachment_write_failure":
    default:
      return new AttachmentWriteFailureError(code);
  }
}

/**
 * The single unified import pipeline used by every source of a new image
 * (BlockNote's `uploadFile` callback, drag-and-drop, clipboard paste — see
 * docs/ATTACHMENT_ARCHITECTURE.md "Import Pipeline"). All three already
 * hand this a standard browser `File`; this function reads its bytes,
 * sends them to the Rust `import_attachment_from_bytes` command (which
 * validates real content, hashes, and stores them — see
 * `src-tauri/src/attachments.rs`), records the resulting metadata via the
 * attachment repository, and returns a stable `nexanote://attachment/<id>`
 * URI. Client-side size/emptiness checks run first purely to fail fast
 * with a clear error before spending time reading/transferring bytes that
 * Rust would reject anyway — Rust re-validates independently and is the
 * actual authority (never trust a client-side check alone).
 */
export async function importAttachmentFile(
  file: File,
  pageId: string,
  repository: AttachmentRepository,
): Promise<ImportedAttachment> {
  if (file.size === 0) {
    throw new InvalidImageError("file is empty");
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new ImageTooLargeError(file.size, MAX_IMAGE_SIZE_BYTES);
  }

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
      originalName: imported.originalName ?? file.name ?? "image",
      relativePath: imported.relativePath,
      mimeType: imported.mimeType as AllowedImageMimeType,
      sizeBytes: imported.sizeBytes,
      sha256: imported.sha256,
      width: imported.width,
      height: imported.height,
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
