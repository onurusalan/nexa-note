export type AppErrorCode =
  | "PAGE_NOT_FOUND"
  | "PARENT_NOT_FOUND"
  | "INVALID_TITLE"
  | "INVALID_PARENT"
  | "CYCLE_DETECTED"
  | "PAGE_TRASHED"
  | "VALIDATION_FAILED"
  | "DATABASE_ERROR"
  | "CONTENT_NOT_FOUND"
  | "INVALID_CONTENT"
  | "UNSUPPORTED_SCHEMA_VERSION"
  | "ATTACHMENT_NOT_FOUND"
  | "ATTACHMENT_MISSING_ON_DISK"
  | "UNSUPPORTED_IMAGE_TYPE"
  | "IMAGE_TOO_LARGE"
  | "INVALID_IMAGE"
  | "INVALID_ATTACHMENT_URI"
  | "ATTACHMENT_WRITE_FAILURE"
  | "ATTACHMENT_DATABASE_FAILURE"
  | "ATTACHMENT_PERMISSION_FAILURE"
  | "INVALID_PDF"
  | "PDF_TOO_LARGE"
  | "PDF_PASSWORD_REQUIRED"
  | "PDF_INCORRECT_PASSWORD"
  | "UNSUPPORTED_FILE_TYPE"
  | "FILE_TOO_LARGE";

/**
 * Base class for all domain/repository errors. UI code (once built) is
 * expected to catch `AppError` and branch on `code`, never on raw SQL
 * driver error messages — see docs/ARCHITECTURE.md "Error Handling
 * Strategy" and docs/SECURITY.md ("Do not expose raw database internals").
 */
export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
  }
}

export class PageNotFoundError extends AppError {
  constructor(pageId: string) {
    super("PAGE_NOT_FOUND", `Page not found: ${pageId}`);
    this.name = "PageNotFoundError";
  }
}

export class ParentNotFoundError extends AppError {
  constructor(parentId: string) {
    super("PARENT_NOT_FOUND", `Parent page not found: ${parentId}`);
    this.name = "ParentNotFoundError";
  }
}

export class InvalidTitleError extends AppError {
  constructor(reason: string) {
    super("INVALID_TITLE", `Invalid page title: ${reason}`);
    this.name = "InvalidTitleError";
  }
}

export class InvalidParentError extends AppError {
  constructor(parentId: string, reason: string) {
    super("INVALID_PARENT", `Invalid parent ${parentId}: ${reason}`);
    this.name = "InvalidParentError";
  }
}

export class CycleDetectedError extends AppError {
  constructor(pageId: string, targetParentId: string) {
    super(
      "CYCLE_DETECTED",
      `Cannot move page ${pageId} under ${targetParentId}: would create a cycle`,
    );
    this.name = "CycleDetectedError";
  }
}

export class PageTrashedError extends AppError {
  constructor(pageId: string, reason: string) {
    super("PAGE_TRASHED", `Page ${pageId} is trashed: ${reason}`);
    this.name = "PageTrashedError";
  }
}

export class ValidationError extends AppError {
  constructor(reason: string) {
    super("VALIDATION_FAILED", reason);
    this.name = "ValidationError";
  }
}

/**
 * Wraps an unexpected error from the SQL driver (syntax error, constraint
 * violation the caller didn't anticipate, I/O failure, etc.). The original
 * error is retained as `cause` for development logs; it is never surfaced
 * verbatim to a caller expected to render it to the user.
 */
export class DatabaseError extends AppError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("DATABASE_ERROR", message, options);
    this.name = "DatabaseError";
  }
}

/** A page's `page_contents` row is missing. Defensive — Phase 1A always creates one at page-creation time. */
export class ContentNotFoundError extends AppError {
  constructor(pageId: string) {
    super("CONTENT_NOT_FOUND", `Page content not found: ${pageId}`);
    this.name = "ContentNotFoundError";
  }
}

/** Stored `content_json` is not valid JSON, or doesn't structurally look like a BlockNote block array. */
export class InvalidContentError extends AppError {
  constructor(pageId: string, reason: string, options?: { cause?: unknown }) {
    super("INVALID_CONTENT", `Invalid stored content for page ${pageId}: ${reason}`, options);
    this.name = "InvalidContentError";
  }
}

/** Stored `schema_version` is newer than this app build understands. */
export class UnsupportedSchemaVersionError extends AppError {
  constructor(pageId: string, storedVersion: number, supportedVersion: number) {
    super(
      "UNSUPPORTED_SCHEMA_VERSION",
      `Page ${pageId} content schema version ${storedVersion} is newer than the supported version ${supportedVersion}`,
    );
    this.name = "UnsupportedSchemaVersionError";
  }
}

/** No `attachments` row exists for the given id. */
export class AttachmentNotFoundError extends AppError {
  constructor(attachmentId: string) {
    super("ATTACHMENT_NOT_FOUND", `Attachment not found: ${attachmentId}`);
    this.name = "AttachmentNotFoundError";
  }
}

/** An `attachments` row exists, but its `relative_path` does not resolve to a file on disk. */
export class AttachmentMissingOnDiskError extends AppError {
  constructor(attachmentId: string) {
    super("ATTACHMENT_MISSING_ON_DISK", `Attachment file missing on disk: ${attachmentId}`);
    this.name = "AttachmentMissingOnDiskError";
  }
}

/** The imported file's real decoded content is not one of the allowed image MIME types. */
export class UnsupportedImageTypeError extends AppError {
  constructor(reason: string) {
    super("UNSUPPORTED_IMAGE_TYPE", `Unsupported image type: ${reason}`);
    this.name = "UnsupportedImageTypeError";
  }
}

/** The file exceeds the maximum allowed byte size before any bytes are permanently stored. */
export class ImageTooLargeError extends AppError {
  constructor(sizeBytes: number, maxBytes: number) {
    super("IMAGE_TOO_LARGE", `Image (${sizeBytes} bytes) exceeds the maximum of ${maxBytes} bytes`);
    this.name = "ImageTooLargeError";
  }
}

/** The file could not be decoded as a valid image, or its dimensions are invalid/excessive. */
export class InvalidImageError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("INVALID_IMAGE", `Invalid image: ${reason}`, options);
    this.name = "InvalidImageError";
  }
}

/** A value that was expected to be a `nexanote://attachment/<uuid>` URI is malformed. */
export class InvalidAttachmentUriError extends AppError {
  constructor(value: string) {
    super("INVALID_ATTACHMENT_URI", `Invalid attachment URI: ${value}`);
    this.name = "InvalidAttachmentUriError";
  }
}

/** The Rust-side staging/finalize write failed (disk full, permission denied, etc.). */
export class AttachmentWriteFailureError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("ATTACHMENT_WRITE_FAILURE", `Could not store attachment: ${reason}`, options);
    this.name = "AttachmentWriteFailureError";
  }
}

/** The attachment file was written successfully but its metadata row could not be inserted. */
export class AttachmentDatabaseFailureError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("ATTACHMENT_DATABASE_FAILURE", `Could not save attachment metadata: ${reason}`, options);
    this.name = "AttachmentDatabaseFailureError";
  }
}

/** The OS denied access to a user-selected source file, or a Rust-side path/permission check failed. */
export class AttachmentPermissionFailureError extends AppError {
  constructor(reason: string) {
    super("ATTACHMENT_PERMISSION_FAILURE", `Attachment permission failure: ${reason}`);
    this.name = "AttachmentPermissionFailureError";
  }
}

/** The file does not have a valid `%PDF-` signature, or PDF.js could not parse it. */
export class InvalidPdfError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("INVALID_PDF", `This PDF could not be opened: ${reason}`, options);
    this.name = "InvalidPdfError";
  }
}

/** The PDF exceeds the maximum allowed byte size before any bytes are permanently stored. */
export class PdfTooLargeError extends AppError {
  constructor(sizeBytes: number, maxBytes: number) {
    super("PDF_TOO_LARGE", `This PDF (${sizeBytes} bytes) exceeds the maximum of ${maxBytes} bytes`);
    this.name = "PdfTooLargeError";
  }
}

/** PDF.js reported the document requires a password before it can be opened. */
export class PdfPasswordRequiredError extends AppError {
  constructor() {
    super("PDF_PASSWORD_REQUIRED", "This PDF is password protected");
    this.name = "PdfPasswordRequiredError";
  }
}

/** The password entered for a protected PDF was rejected by PDF.js. */
export class PdfIncorrectPasswordError extends AppError {
  constructor() {
    super("PDF_INCORRECT_PASSWORD", "Incorrect password");
    this.name = "PdfIncorrectPasswordError";
  }
}

/** A file's real content did not match any supported image/PDF/generic-file format. */
export class UnsupportedFileTypeError extends AppError {
  constructor(reason: string) {
    super("UNSUPPORTED_FILE_TYPE", `Unsupported file type: ${reason}`);
    this.name = "UnsupportedFileTypeError";
  }
}

/** A generic (non-image, non-PDF) file exceeds the maximum allowed byte size. */
export class FileTooLargeError extends AppError {
  constructor(sizeBytes: number, maxBytes: number) {
    super("FILE_TOO_LARGE", `This file (${sizeBytes} bytes) exceeds the maximum of ${maxBytes} bytes`);
    this.name = "FileTooLargeError";
  }
}
