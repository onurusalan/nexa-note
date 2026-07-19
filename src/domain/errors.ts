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
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_AUDIO_TYPE"
  | "AUDIO_TOO_LARGE"
  | "INVALID_AUDIO"
  | "VERSION_NOT_FOUND"
  | "VERSION_INVALID"
  | "RECOVERY_NOT_FOUND"
  | "RECOVERY_STALE"
  | "BACKUP_IN_PROGRESS"
  | "RESTORE_IN_PROGRESS"
  | "BACKUP_CREATION_FAILED"
  | "BACKUP_INVALID"
  | "BACKUP_UNSUPPORTED"
  | "BACKUP_MISSING_FILE"
  | "BACKUP_INTEGRITY_FAILED"
  | "BACKUP_SCHEMA_TOO_NEW"
  | "BACKUP_RESTORE_FAILED"
  | "STORAGE_UNAVAILABLE"
  | "ATTACHMENT_NOT_AUDIO"
  | "TRANSCRIPT_USER_EDITED_CONFLICT"
  | "OFFLINE_RECOGNITION_UNAVAILABLE"
  | "SPEECH_PERMISSION_DENIED"
  | "TRANSCRIPTION_FAILED"
  | "TRANSCRIPT_NOT_FOUND"
  | "TRANSCRIPTION_ALREADY_IN_PROGRESS"
  | "TRANSCRIPTION_CANCELLED"
  | "WHITEBOARD_NOT_FOUND";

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

/** A file's real content did not match any supported audio container/signature (M4A/MP4, WAV, MP3). */
export class UnsupportedAudioTypeError extends AppError {
  constructor(reason: string) {
    super("UNSUPPORTED_AUDIO_TYPE", `Unsupported audio type: ${reason}`);
    this.name = "UnsupportedAudioTypeError";
  }
}

/** An audio file exceeds the maximum allowed byte size before any bytes are permanently stored. */
export class AudioTooLargeError extends AppError {
  constructor(sizeBytes: number, maxBytes: number) {
    super("AUDIO_TOO_LARGE", `This audio (${sizeBytes} bytes) exceeds the maximum of ${maxBytes} bytes`);
    this.name = "AudioTooLargeError";
  }
}

/** The audio container passed its signature check but failed a structural sanity check (e.g. a WAV `fmt ` chunk that doesn't parse). */
export class InvalidAudioError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("INVALID_AUDIO", `This audio could not be imported: ${reason}`, options);
    this.name = "InvalidAudioError";
  }
}

/** No `page_versions` row exists for the given id (or it doesn't belong to the given page). */
export class VersionNotFoundError extends AppError {
  constructor(versionId: string) {
    super("VERSION_NOT_FOUND", `Version not found: ${versionId}`);
    this.name = "VersionNotFoundError";
  }
}

/** A `page_versions` row's stored content could not be parsed/validated (defensive; versions are written by the app itself). */
export class VersionInvalidError extends AppError {
  constructor(versionId: string, reason: string, options?: { cause?: unknown }) {
    super("VERSION_INVALID", `Invalid version ${versionId}: ${reason}`, options);
    this.name = "VersionInvalidError";
  }
}

/** No `page_recovery_drafts` row exists for the given page. */
export class RecoveryNotFoundError extends AppError {
  constructor(pageId: string) {
    super("RECOVERY_NOT_FOUND", `No recovery draft for page: ${pageId}`);
    this.name = "RecoveryNotFoundError";
  }
}

/** The recovery draft was written by an editor session older than the one now asking to restore/discard it. */
export class RecoveryStaleError extends AppError {
  constructor(pageId: string) {
    super("RECOVERY_STALE", `Recovery draft for page ${pageId} is stale`);
    this.name = "RecoveryStaleError";
  }
}

/** A backup operation was requested while another backup is already in progress (see the Rust-side operation lock). */
export class BackupInProgressError extends AppError {
  constructor() {
    super("BACKUP_IN_PROGRESS", "A backup is already in progress");
    this.name = "BackupInProgressError";
  }
}

/** A backup/restore operation was requested while a restore is already in progress. */
export class RestoreInProgressError extends AppError {
  constructor() {
    super("RESTORE_IN_PROGRESS", "A restore is already in progress");
    this.name = "RestoreInProgressError";
  }
}

/** Backup archive creation failed (disk full, permission denied, I/O error, etc.). */
export class BackupCreationFailedError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("BACKUP_CREATION_FAILED", `Could not create backup: ${reason}`, options);
    this.name = "BackupCreationFailedError";
  }
}

/** Backup verification failed one or more structural/integrity checks. */
export class BackupInvalidError extends AppError {
  constructor(backupId: string, reason: string) {
    super("BACKUP_INVALID", `Backup ${backupId} is invalid: ${reason}`);
    this.name = "BackupInvalidError";
  }
}

/** The backup archive's format version is not one this app build understands. */
export class BackupUnsupportedError extends AppError {
  constructor(reason: string) {
    super("BACKUP_UNSUPPORTED", `Unsupported backup format: ${reason}`);
    this.name = "BackupUnsupportedError";
  }
}

/** No `backup_records` row exists for the given id, or its archive file is missing on disk. */
export class BackupMissingFileError extends AppError {
  constructor(backupId: string) {
    super("BACKUP_MISSING_FILE", `Backup file missing: ${backupId}`);
    this.name = "BackupMissingFileError";
  }
}

/** A backup's SQLite snapshot failed `PRAGMA integrity_check`/`foreign_key_check`, or its stored hash does not match its actual bytes. */
export class BackupIntegrityFailedError extends AppError {
  constructor(backupId: string, reason: string) {
    super("BACKUP_INTEGRITY_FAILED", `Backup ${backupId} failed integrity verification: ${reason}`);
    this.name = "BackupIntegrityFailedError";
  }
}

/** The backup's database schema version is newer than this app build supports restoring. */
export class BackupSchemaTooNewError extends AppError {
  constructor(backupId: string) {
    super("BACKUP_SCHEMA_TOO_NEW", `Backup ${backupId} was created by a newer version of NexaNote`);
    this.name = "BackupSchemaTooNewError";
  }
}

/** Restoring from a backup failed. Active application data is guaranteed unchanged when this is thrown. */
export class BackupRestoreFailedError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("BACKUP_RESTORE_FAILED", `Could not restore backup: ${reason}`, options);
    this.name = "BackupRestoreFailedError";
  }
}

/** The application-data directory (backups root, attachments root) could not be accessed. */
export class StorageUnavailableError extends AppError {
  constructor(reason: string) {
    super("STORAGE_UNAVAILABLE", `Storage unavailable: ${reason}`);
    this.name = "StorageUnavailableError";
  }
}

/** Transcription was requested for an attachment whose `kind` is not `"audio"`. */
export class AttachmentNotAudioError extends AppError {
  constructor(attachmentId: string) {
    super("ATTACHMENT_NOT_AUDIO", `Attachment is not an audio note: ${attachmentId}`);
    this.name = "AttachmentNotAudioError";
  }
}

/** A transcript already exists and has user edits — retranscribing would silently discard them; the caller must confirm replacement first. */
export class TranscriptUserEditedConflictError extends AppError {
  constructor(attachmentId: string) {
    super(
      "TRANSCRIPT_USER_EDITED_CONFLICT",
      `Transcript for attachment ${attachmentId} has user edits and was not overwritten`,
    );
    this.name = "TranscriptUserEditedConflictError";
  }
}

/** No on-device speech recognizer is available for the requested language on this Mac. Never falls back to network recognition. */
export class OfflineRecognitionUnavailableError extends AppError {
  constructor(languageCode: string) {
    super(
      "OFFLINE_RECOGNITION_UNAVAILABLE",
      `On-device speech recognition is not available for ${languageCode} on this Mac`,
    );
    this.name = "OfflineRecognitionUnavailableError";
  }
}

/** The user has not granted (or has denied/restricted) Speech Recognition permission in macOS System Settings. */
export class SpeechPermissionDeniedError extends AppError {
  constructor() {
    super("SPEECH_PERMISSION_DENIED", "Speech recognition permission was not granted");
    this.name = "SpeechPermissionDeniedError";
  }
}

/** The native Speech engine could not produce a transcript (unrecognizable audio, timeout, or a cancelled/late recognition task). */
export class TranscriptionFailedError extends AppError {
  constructor(reason: string, options?: { cause?: unknown }) {
    super("TRANSCRIPTION_FAILED", `Transcription failed: ${reason}`, options);
    this.name = "TranscriptionFailedError";
  }
}

/** The user cancelled an in-progress transcription via `cancel_transcription` — a normal outcome, never a real failure. */
export class TranscriptionCancelledError extends AppError {
  constructor() {
    super("TRANSCRIPTION_CANCELLED", "Transcription was cancelled");
    this.name = "TranscriptionCancelledError";
  }
}

/** No `whiteboards` row exists for the given id. */
export class WhiteboardNotFoundError extends AppError {
  constructor(whiteboardId: string) {
    super("WHITEBOARD_NOT_FOUND", `Whiteboard not found: ${whiteboardId}`);
    this.name = "WhiteboardNotFoundError";
  }
}

/** No `audio_transcripts` row exists for the given id. */
export class TranscriptNotFoundError extends AppError {
  constructor(transcriptId: string) {
    super("TRANSCRIPT_NOT_FOUND", `Transcript not found: ${transcriptId}`);
    this.name = "TranscriptNotFoundError";
  }
}

/** A transcription is already running for this attachment — the Rust-side `SpeechState` in-flight guard rejected a second concurrent request. */
export class TranscriptionAlreadyInProgressError extends AppError {
  constructor(attachmentId: string) {
    super(
      "TRANSCRIPTION_ALREADY_IN_PROGRESS",
      `A transcription is already running for attachment ${attachmentId}`,
    );
    this.name = "TranscriptionAlreadyInProgressError";
  }
}
