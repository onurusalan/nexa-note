import { AppError } from "../domain/errors";

/**
 * Maps a thrown error to safe, user-facing copy. Never surfaces SQL text,
 * stack traces, or filesystem paths — see docs/SECURITY.md ("Do not expose
 * raw database internals directly to future UI code").
 */
export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) {
    switch (error.code) {
      case "PAGE_NOT_FOUND":
        return "This page could not be found. It may have been deleted.";
      case "PARENT_NOT_FOUND":
        return "The parent page could not be found.";
      case "INVALID_TITLE":
        return "Please enter a valid title.";
      case "INVALID_PARENT":
        return "That page can't be used as a parent right now.";
      case "CYCLE_DETECTED":
        return "A page can't be moved inside itself or one of its own pages.";
      case "PAGE_TRASHED":
        return "This page is in Trash and isn't available right now.";
      case "VALIDATION_FAILED":
        return "Some of the information provided isn't valid.";
      case "DATABASE_ERROR":
        return "Something went wrong accessing the local database.";
      case "CONTENT_NOT_FOUND":
        return "This page's content could not be found.";
      case "INVALID_CONTENT":
        return "This page's content couldn't be read. It hasn't been changed — you can try again or navigate elsewhere.";
      case "UNSUPPORTED_SCHEMA_VERSION":
        return "This page was created with a newer version of NexaNote and can't be opened here.";
      case "ATTACHMENT_NOT_FOUND":
      case "ATTACHMENT_MISSING_ON_DISK":
        return "This file is unavailable.";
      case "UNSUPPORTED_IMAGE_TYPE":
        return "This image type is not supported.";
      case "IMAGE_TOO_LARGE":
        return "This image is too large.";
      case "INVALID_IMAGE":
        return "This image could not be opened.";
      case "INVALID_ATTACHMENT_URI":
        return "This attachment reference is invalid.";
      case "ATTACHMENT_WRITE_FAILURE":
      case "ATTACHMENT_DATABASE_FAILURE":
        return "Something went wrong saving this file.";
      case "ATTACHMENT_PERMISSION_FAILURE":
        return "Something went wrong accessing this file.";
      case "INVALID_PDF":
        return "This PDF could not be opened.";
      case "PDF_TOO_LARGE":
        return "This PDF is too large.";
      case "PDF_PASSWORD_REQUIRED":
        return "This PDF is password protected.";
      case "PDF_INCORRECT_PASSWORD":
        return "Incorrect password.";
      case "UNSUPPORTED_FILE_TYPE":
        return "This file type is not supported.";
      case "FILE_TOO_LARGE":
        return "This file is too large.";
      case "UNSUPPORTED_AUDIO_TYPE":
        return "This audio type is not supported.";
      case "AUDIO_TOO_LARGE":
        return "This audio file is too large.";
      case "INVALID_AUDIO":
        return "This audio could not be imported.";
      case "VERSION_NOT_FOUND":
        return "This version could not be found.";
      case "VERSION_INVALID":
        return "This version's content could not be read.";
      case "RECOVERY_NOT_FOUND":
        return "No recoverable changes were found.";
      case "RECOVERY_STALE":
        return "This recovery data is from an older session and is no longer available.";
      case "BACKUP_IN_PROGRESS":
        return "A backup is already in progress. Please wait for it to finish.";
      case "RESTORE_IN_PROGRESS":
        return "A restore is already in progress. Please wait for it to finish.";
      case "BACKUP_CREATION_FAILED":
        return "The backup could not be created.";
      case "BACKUP_INVALID":
        return "This backup is invalid and cannot be used.";
      case "BACKUP_UNSUPPORTED":
        return "This backup was created by an unsupported or newer version of NexaNote.";
      case "BACKUP_MISSING_FILE":
        return "This backup's file is missing.";
      case "BACKUP_INTEGRITY_FAILED":
        return "This backup failed integrity verification and cannot be used.";
      case "BACKUP_SCHEMA_TOO_NEW":
        return "This backup was created by a newer version of NexaNote and can't be restored here.";
      case "BACKUP_RESTORE_FAILED":
        return "The backup could not be restored. Your existing data was not changed.";
      case "STORAGE_UNAVAILABLE":
        return "Local storage is unavailable right now.";
      case "ATTACHMENT_NOT_AUDIO":
        return "This attachment is not an audio note.";
      case "TRANSCRIPT_USER_EDITED_CONFLICT":
        return "This transcript has edits that would be lost. Replace it, or keep your edited version.";
      case "OFFLINE_RECOGNITION_UNAVAILABLE":
        return "On-device speech recognition isn't available for this language on this Mac.";
      case "SPEECH_PERMISSION_DENIED":
        return "Speech recognition permission was not granted. Allow it in System Settings to transcribe audio.";
      case "TRANSCRIPTION_FAILED":
        return "This audio could not be transcribed.";
      case "TRANSCRIPT_NOT_FOUND":
        return "This transcript could not be found.";
      case "TRANSCRIPTION_ALREADY_IN_PROGRESS":
        return "This audio is already being transcribed.";
      case "TRANSCRIPTION_CANCELLED":
        return "Transcription was cancelled.";
      default:
        return "Something went wrong.";
    }
  }
  return "Something went wrong. Please try again.";
}

/**
 * Matches wording Tauri/OS-level errors typically use when an operation is
 * blocked by capability/ACL configuration (e.g. a plugin command not
 * listed in `src-tauri/capabilities/*.json`), so such failures are
 * identifiable in development logs as `database_permission_error` rather
 * than a generic `database_error`. This is a heuristic over the
 * underlying error text (dev logs only — never shown to the user), added
 * after a Phase 1 investigation into a reported "New page" write failure;
 * see docs/ARCHITECTURE.md "Runtime Diagnostics" for the full story.
 */
const PERMISSION_ERROR_PATTERN = /not allowed|permission|forbidden|denied|capability|acl/i;

function extractCauseMessage(error: Error): string | undefined {
  const cause = (error as { cause?: unknown }).cause;
  if (cause === undefined) return undefined;
  if (cause instanceof Error) return cause.message;
  if (typeof cause === "string") return cause;
  try {
    return JSON.stringify(cause);
  } catch {
    return String(cause);
  }
}

function classifyDevErrorCategory(error: AppError, causeMessage: string | undefined): string {
  if (error.code === "DATABASE_ERROR") {
    if (causeMessage && PERMISSION_ERROR_PATTERN.test(causeMessage)) {
      return "database_permission_error";
    }
    return "database_error";
  }
  return error.code.toLowerCase();
}

/**
 * Logs non-sensitive development context for a caught error: the
 * operation name (`scope`), a coarse category (e.g.
 * `database_permission_error` vs. `database_error`), the domain code, and
 * — dev-console only, never shown to the user via {@link toUserMessage} —
 * the underlying cause message when one is attached (e.g. the real Tauri
 * SQL plugin/IPC error text), so a capability misconfiguration is
 * distinguishable from an ordinary SQL/runtime failure without exposing
 * either to the UI. Never logs page content.
 */
export function logDevError(scope: string, error: unknown): void {
  if (error instanceof AppError) {
    const causeMessage = extractCauseMessage(error);
    const category = classifyDevErrorCategory(error, causeMessage);
    const causeSuffix = causeMessage ? ` cause="${causeMessage}"` : "";
    console.error(
      `[nexanote:${scope}] operation=${scope} category=${category} code=${error.code}: ${error.message}${causeSuffix}`,
    );
  } else if (error instanceof Error) {
    console.error(
      `[nexanote:${scope}] operation=${scope} category=unexpected_error: ${error.message}`,
    );
  } else {
    console.error(
      `[nexanote:${scope}] operation=${scope} category=unexpected_error: non-Error thrown`,
    );
  }
}
