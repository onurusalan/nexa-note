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
  | "UNSUPPORTED_SCHEMA_VERSION";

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
