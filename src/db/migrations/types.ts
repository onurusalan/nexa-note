/**
 * A single schema migration.
 *
 * `up` is an ordered list of *individual* SQL statements (no `;`-separated
 * batches — see {@link ../sqlDriver.SqlDriver}). `version` must be unique
 * and is used both for ordering and for tracking in `schema_migrations`.
 */
export interface Migration {
  version: number;
  name: string;
  up: readonly string[];
}
