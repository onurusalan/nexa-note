/**
 * Thrown when the migration runner cannot bring the database to the
 * expected schema state. Startup code must let this propagate visibly
 * (e.g. into an unrecoverable startup error screen) rather than swallow it.
 */
export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MigrationError";
  }
}
