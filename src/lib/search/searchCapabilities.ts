/**
 * Phase 14 — FTS5 capability verification. Never assumed: the bundled
 * SQLite build is actually probed through the same {@link SqlDriver}
 * every other repository uses, via a read-only `PRAGMA compile_options`
 * (no schema mutation, no temp table created/dropped, nothing
 * destructive) — see docs/SEARCH_FTS5_FOUNDATION.md "FTS5 capability
 * verification" for why this was verified empirically for this
 * project's actual bundled runtime (shared `libsqlite3-sys` between
 * `rusqlite` and `sqlx-sqlite`/`tauri-plugin-sql`, SQLite 3.46.0,
 * `ENABLE_FTS5` compiled in) rather than assumed.
 */

import type { SqlDriver } from "../../db/sqlDriver";

export interface SearchCapabilities {
  sqliteVersion: string;
  fts5Available: boolean;
  /** The tokenizer this app actually configures when FTS5 is available — see `searchRepository.ts`'s virtual-table DDL. `null` when FTS5 itself is unavailable. */
  tokenizer: string | null;
  /** A short, user-safe explanation — never a raw SQLite error message. */
  detail: string;
}

export const CONFIGURED_TOKENIZER = "unicode61 remove_diacritics 2";

interface CompileOptionRow {
  compile_options: string;
}

interface VersionRow {
  "sqlite_version()": string;
}

/**
 * Read-only, non-destructive: `PRAGMA compile_options` and
 * `SELECT sqlite_version()` are the only two statements this function
 * ever executes — no table is created, altered, or dropped, so this is
 * always safe to call on the real application database, including
 * before any Phase 14 migration has run.
 */
export async function detectSearchCapabilities(driver: SqlDriver): Promise<SearchCapabilities> {
  try {
    const [versionRows, optionRows] = await Promise.all([
      driver.select<VersionRow>("SELECT sqlite_version()"),
      driver.select<CompileOptionRow>("PRAGMA compile_options"),
    ]);
    const sqliteVersion = versionRows[0]?.["sqlite_version()"] ?? "unknown";
    const fts5Available = optionRows.some((row) => row.compile_options?.toUpperCase() === "ENABLE_FTS5");
    return {
      sqliteVersion,
      fts5Available,
      tokenizer: fts5Available ? CONFIGURED_TOKENIZER : null,
      detail: fts5Available
        ? `SQLite ${sqliteVersion} with FTS5 support`
        : `SQLite ${sqliteVersion} was built without FTS5 — search is unavailable`,
    };
  } catch {
    // A capability probe must never throw and never crash app startup —
    // an unreadable/unavailable database at this exact moment (a very
    // early startup race, an already-closed connection in a test) is
    // reported as "unavailable", not propagated.
    return {
      sqliteVersion: "unknown",
      fts5Available: false,
      tokenizer: null,
      detail: "Could not determine SQLite search capability",
    };
  }
}
