import type { SqlDriver } from "../sqlDriver";

/**
 * A single schema migration.
 *
 * `up` is normally an ordered list of *individual* SQL statements (no
 * `;`-separated batches — see {@link ../sqlDriver.SqlDriver}). It may
 * instead be a function receiving the driver directly, for the rare
 * migration that needs to branch on runtime capability (e.g. whether an
 * optional SQLite extension is compiled in) rather than always running a
 * fixed statement list — see `0011_search_fts5.ts` for the one migration
 * that uses this form. Either way, `runMigrations` wraps the whole `up`
 * in one transaction per migration; `version` must be unique and is used
 * both for ordering and for tracking in `schema_migrations`.
 */
export interface Migration {
  version: number;
  name: string;
  up: readonly string[] | ((driver: SqlDriver) => Promise<void>);
}
