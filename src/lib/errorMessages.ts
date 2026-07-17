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
      default:
        return "Something went wrong.";
    }
  }
  return "Something went wrong. Please try again.";
}

/**
 * Logs non-sensitive development context for a caught error: the error's
 * domain code (if any) and message, never page content. `scope` identifies
 * which hook/operation logged it (e.g. `"usePageTree"`).
 */
export function logDevError(scope: string, error: unknown): void {
  if (error instanceof AppError) {
    console.error(`[nexanote:${scope}] ${error.code}: ${error.message}`);
  } else if (error instanceof Error) {
    console.error(`[nexanote:${scope}] unexpected error: ${error.message}`);
  } else {
    console.error(`[nexanote:${scope}] unexpected non-Error thrown`);
  }
}
