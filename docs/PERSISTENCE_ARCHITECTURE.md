# Persistence Architecture (Phase A)

This document explains the transactional-correctness risk that existed
after Phase 2C1 and how Phase A ("Harden NexaNote transactional
persistence") closes it, which operations changed, which stayed the same,
and why.

**Phase B note**: the `DbState` connection this document introduces
gained a second consumer in Phase B — `reveal_attachment_in_finder`/
`open_attachment_external` (`src-tauri/src/attachments.rs`) now query it
directly to resolve a stable attachment UUID to a relative path
server-side, rather than trusting a path from the frontend. This is a
read-only, single-statement query (no transaction needed), reusing the
same shared connection rather than opening a third one — see
[PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Rust Commands".

## The risk

Production SQL access from React goes through `@tauri-apps/plugin-sql`,
which opens SQLite via a real `sqlx` connection pool
(`max_connections` = 10 by default) on the Rust side. Every
`execute()`/`select()` IPC call independently acquires *some* pooled
connection, runs its statement, and releases it back — there is no session
affinity between calls.

`src/db/callQueue.ts` (`CallQueue`) strictly serializes those IPC calls in
FIFO order on the JS side. This was added during a Phase 1 runtime hotfix
after a real `"cannot commit - no transaction is active"` failure was
observed under concurrent app activity, and it did fix that failure. But it
is not a *contractual* guarantee that a multi-statement transaction
(`BEGIN`, one or more statements, `COMMIT`, each issued as a separate IPC
call — see `src/db/transaction.ts`'s `withTransaction`) lands entirely on
one physical connection:

- `CallQueue` guarantees calls run one-at-a-time, in order, with no two
  calls *in flight* simultaneously.
- It does **not** guarantee that sequential calls acquire the *same*
  connection from the pool. Each call does its own
  acquire → execute → release cycle; the pool is free to hand back any idle
  connection on the next acquire, not necessarily the one just released.

In practice, with `CallQueue` removing concurrent activity, the pool is
*very likely* to keep re-handing back the same recently-idle connection
(many pool implementations — sqlx's included — prefer the most recently
released connection), which is why the original hotfix worked and no
further failures were observed through Phase 2C1. But "likely, given
observed pool implementation behavior" is not "structurally guaranteed."
If a statement after `BEGIN` ever lands on a different connection, it runs
in autocommit mode on that connection (so it silently applies on its own),
and the later `COMMIT` fails with `"cannot commit - no transaction is
active"` on yet another connection — turning what should be one atomic
multi-row write into a set of independently-committed writes, with a
confusing failure surfacing even when every write actually landed. Worse:
if a *later* statement in the sequence legitimately fails (a real
constraint violation, not a pool artifact), an *earlier* statement that
already committed in autocommit mode will not be rolled back, leaving
genuinely inconsistent multi-table state (e.g. a `pages` row with no
matching `page_contents` row).

As Phase 2C1 introduced attachments and future phases add versions, links,
and a search index — all touching multiple tables per logical
write — this gap could no longer stay theoretical.

## Transaction inventory

Every use of `withTransaction` in `src/repositories/pageRepository.ts` as
of Phase A, and the decision for each:

| Operation | Tables written | IPC calls inside the transaction | Genuinely multi-write? | Decision |
|---|---|---|---|---|
| `createPage` | `pages`, `page_contents` | 2 `INSERT`s (+ reads) | **Yes** | Moved to Rust (`create_page_with_content`) |
| `restorePage` | `pages` (up to 2 statements: optional reparent `UPDATE`, cascade `UPDATE`) | up to 2 `UPDATE`s (+ reads) | **Yes** | Moved to Rust (`restore_page_cascade`) |
| `movePageToTrash` | `pages` | 1 `UPDATE` (a recursive-CTE cascade, but one statement) | No — single statement is atomic on whichever connection it lands on | Unchanged (SQL plugin) |
| `renamePage` | `pages` | 1 `UPDATE` (+ a read) | No | Unchanged |
| `movePage` | `pages` | 1 `UPDATE` (+ reads) | No | Unchanged |
| `addFavorite` | `favorites` | 1 `INSERT` (+ reads) | No | Unchanged |
| `recordRecentPage` | `recent_pages` | 1 upsert `INSERT` (+ a read) | No | Unchanged |
| `savePageContent` | `page_contents` (`pages.updated_at` follows via migration 0002's trigger, not a second app statement) | 1 `UPDATE` | No | Unchanged |
| `runMigrations` (`src/db/migrationRunner.ts`) | `schema_migrations` + whatever a given migration's DDL touches | N statements per migration | Yes, but only ever runs once per migration, at bootstrap, before any other DB activity — no concurrent access is possible at that point | Unchanged (already effectively safe by timing, not by structure) |

Phase C additions (`src/db/versionRecoveryOperations.ts`,
`src-tauri/src/db.rs`) — see
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md) and
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) for the full designs:

| Operation | Tables written | Genuinely multi-write? | Decision |
|---|---|---|---|
| `savePageContentVersioned` | `page_contents`, conditionally `page_versions` (insert + retention prune), `page_recovery_drafts` (delete) | **Yes** | Moved to Rust (`save_page_content_versioned`) — this is the new call site normal autosave uses instead of `savePageContent` |
| `createManualVersion` | `page_versions` (read latest + insert) | Arguably single-table, but the read-then-conditional-insert must be atomic against a concurrent automatic save from the same page — kept on the Rust boundary for that guarantee | Moved to Rust (`create_manual_version`) |
| `restorePageVersion` | `pages`, `page_contents`, `page_versions` (before_restore insert), `page_recovery_drafts` (delete) | **Yes** | Moved to Rust (`restore_page_version`) |
| `restoreRecoveryDraft` | `pages`, `page_contents`, `page_versions` (before_restore + recovered inserts), `page_recovery_drafts` (delete) | **Yes** | Moved to Rust (`restore_recovery_draft`) |
| `getDraft`/`upsertDraft`/`discardDraft` | `page_recovery_drafts` only | No — single upsert/delete statement | Unchanged (SQL plugin) |
| `listVersions` | read-only | N/A | Unchanged (SQL plugin) |
| Backup creation/verification (`src-tauri/src/backup.rs`) | `backup_records` (+ filesystem: SQLite online-backup snapshot, ZIP archive write) | Single-row inserts/updates around a much larger non-database operation (the snapshot+archive), not itself a multi-table SQL transaction | Rust command, but for filesystem/operation-locking reasons, not the pool-affinity reason this document otherwise covers — see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#operation-locking) |

`src/db/versionRecoveryOperations.ts` mirrors `atomicPageOperations.ts`'s
exact shape: a `VersionRecoveryOperations` interface,
`createTauriVersionRecoveryOperations()` (production), and
`createSqlDriverVersionRecoveryOperations(driver)` (test fallback and
`createVersionRepository`'s default argument) — same pattern, same
rationale, applied to a second family of operations.

A lone statement is atomic on whichever connection it lands on regardless
of pool behavior — there is nothing for a second statement to disagree
with. The pool-affinity gap only matters when a caller depends on *two or
more* statements committing together, which is exactly `createPage` and
`restorePage`.

`attachments` table writes (`src/repositories/attachmentRepository.ts`)
are a single `INSERT` with no wrapping transaction — same reasoning,
unchanged.

## What changed

`src-tauri/src/db.rs` adds a second, dedicated `rusqlite::Connection`
(feature `bundled`, so no system SQLite dependency), opened once at Tauri
`setup()` against the exact same on-disk file
(`$APPDATA/nexanote.db`) the SQL plugin already uses, held for the process
lifetime behind a `std::sync::Mutex` in Tauri-managed state (`DbState`).
Two typed, narrow commands run entirely inside one
`rusqlite::Transaction`, acquired and committed within a single Tauri
command invocation with **no IPC round-trip between `BEGIN` and
`COMMIT`**:

- `create_page_with_content(input)` — validates the parent (existence,
  not-trashed), assigns the next sibling position, inserts the `pages` row
  and its initial empty `page_contents` row, all-or-nothing.
- `restore_page_cascade(page_id)` — validates the page exists, computes the
  fallback-to-root reparent target if the original parent no longer exists
  or is itself still trashed, and cascade-restores the whole trashed
  subtree, all-or-nothing.

Both commands hold the `Mutex<Connection>` lock for their *entire*
transaction. Two genuinely concurrent Tauri command invocations (two
in-flight IPC calls) block on the mutex rather than interleaving — there
is no window where one call's `BEGIN` can land between another's
statements, because there is only ever one connection and Rust's `Mutex`
serializes access to it at the language level, not by hoping a connection
pool happens to behave a certain way. This is a structural guarantee, not
an empirically-observed one.

Neither command exposes arbitrary SQL. Both take typed, validated input
and perform one specific, named domain operation — no `execute_sql`
command exists or is planned.

### Frontend wiring

`src/db/atomicPageOperations.ts` defines `AtomicPageOperations`, a narrow
interface (`createPageWithContent`, `restorePageCascade`) with two
implementations:

- `createTauriAtomicPageOperations()` — production: `invoke()`s the two
  Rust commands above, maps their plain string error codes
  (`parent_not_found`, `invalid_parent_trashed`, `page_not_found`, anything
  else) onto the same `AppError` subclasses (`ParentNotFoundError`,
  `InvalidParentError`, `PageNotFoundError`, `DatabaseError`) the SQL-plugin
  path already threw, so callers never need to know which transport served
  a given request.
- `createSqlDriverAtomicPageOperations(driver)` — fallback: reproduces the
  exact same statements the pre-Phase-A `createPageImpl`/`restorePageImpl`
  used, still via `withTransaction`. This is `createPageRepository`'s
  *default* second argument, so every existing caller that only ever
  passed a driver (every Vitest repository test, `createTestRepository`,
  the Playwright test harness) keeps working completely unchanged.
  `RepositoryContext.tsx` is the only production call site, and it passes
  `createTauriAtomicPageOperations()` explicitly.

`src/repositories/pageRepository.ts`'s `createPageImpl`/`restorePageImpl`
are now thin: validate input, call the injected `AtomicPageOperations`,
map the returned row through `rowToPage`. Every other repository function
is unchanged.

### Test-only driver hardening

While writing Phase A's concurrency tests, `src/db/testing/nodeSqliteDriver.ts`
(a single, unshared `node:sqlite` connection used by every Vitest
repository test) was found to have the *same* class of problem for a
different reason: with no serialization at all, two concurrent
`withTransaction` calls on that one connection could interleave their
`BEGIN` calls and fail with `"cannot start a transaction within a
transaction."` It now routes every call through the same `CallQueue` class
`TauriSqlDriver` uses, matching production's single-statement
serialization. This does **not** give the fallback path the same
whole-transaction concurrency guarantee Rust's `Mutex`-held-for-the-full-
transaction gives production (see the test-level note in
`src/db/__tests__/atomicPageOperations.test.ts`) — that guarantee is
deliberately only claimed, and only tested, at the Rust layer, where it
actually holds in production.

## What stayed the same

- `src/db/callQueue.ts`, `src/db/tauriSqlDriver.ts`, `src/db/transaction.ts`
  are unchanged. `withTransaction` is still the right tool for every
  single-statement, single-table repository write.
- No existing migration (`0001`, `0002`, `0003`) was modified.
- `AttachmentRepository` is unchanged — its one write is a single
  statement.
- The frontend never gained a broader filesystem/shell/process
  capability; the two new Rust commands are as narrowly scoped as
  `import_attachment_from_bytes`/`reveal_attachment_in_finder` were in
  Phase 2C1.

## Error mapping

| Rust command error code | Mapped TS error |
|---|---|
| `parent_not_found` | `ParentNotFoundError` |
| `invalid_parent_trashed` | `InvalidParentError` |
| `page_not_found` | `PageNotFoundError` |
| `database_lock_failure` / `database_transaction_failure` / `database_query_failure` / `database_write_failure` / anything unrecognized | `DatabaseError` (generic, no internal detail exposed — see docs/SECURITY.md) |

None of these ever reach the user as raw strings, Rust panics, or SQL —
`toUserMessage()` (`src/lib/errorMessages.ts`) is the single place that
turns any `AppError` into user-facing text, unchanged by Phase A.

## Test strategy

- **Rust** (`src-tauri/src/db.rs`, `#[cfg(test)] mod tests`): real
  `rusqlite::Connection` against a real temp SQLite file with the actual
  `pages`/`page_contents` schema (not a mock). Covers: atomic 2-row create,
  orphan-free rejection (nonexistent parent, trashed parent), rollback
  releasing the connection for the next operation, cascade restore over a
  multi-level subtree, fallback-to-root restore, idempotent restore,
  unknown-page rejection, `PRAGMA integrity_check`/`foreign_key_check`
  after a sequence of operations, and — the guarantee this module exists
  for — 8 real OS threads concurrently creating pages against one shared
  `Mutex<Connection>`, asserting zero lost/duplicated/orphaned rows and a
  clean integrity check afterward.
- **Vitest** (`src/db/__tests__/atomicPageOperations.test.ts`): the
  driver-backed fallback against real SQLite (`NodeSqliteDriver`), same
  atomicity assertions as the Rust suite, run through the actual
  `AtomicPageOperations` interface a repository consumes.
  (`src/db/__tests__/atomicPageOperations.tauri.test.ts`): the Tauri
  adapter with `@tauri-apps/api/core`'s `invoke` mocked, verifying command
  names/argument shapes and the full error-code-to-`AppError` mapping
  table above, including an unrecognized code safely degrading to
  `DatabaseError` rather than leaking a raw string.
- **Existing suites**: every pre-Phase-A Vitest/Playwright test continues
  to pass unmodified — `createPageRepository(driver)` (no second argument)
  is still the exact same call every test makes.

## Migration compatibility

No new migration was added in Phase A — no schema changed, only how
`createPage`/`restorePage` execute their existing statements. Both
connections (the SQL plugin's pool and this module's dedicated
connection) point at the identical `nexanote.db` file; `journal_mode =
WAL` (set by `applySafetyPragmas`, run by the SQL-plugin-backed migration
runner at bootstrap) is what makes that safe within one OS process. The
Rust connection does not run migrations itself — by the time any command
in `db.rs` is invoked, the frontend bootstrap has already run
`runMigrations` over the SQL plugin's connection to the same file.

## Known limitations

- Only `createPage` and `restorePage` were moved. If a future phase adds
  another genuinely multi-write page-tree mutation, it should be added to
  this same Rust module and this same inventory table, not bolted onto
  `withTransaction`.
- The Rust-side `Mutex<Connection>` serializes *all* multi-statement page
  mutations through one lock — acceptable for a single-user desktop app
  with low write concurrency, but a design that would not scale to
  high-concurrency multi-writer use (not a goal of NexaNote).
- `movePageToTrash`'s cascade is a single statement and therefore already
  atomic without this module; it was deliberately left on the SQL-plugin
  path rather than moved for symmetry alone, per the project's "prefer
  deferral over an unreliable implementation" — moving something that
  already has no risk adds surface area without closing any real gap.
