# NexaNote — SQLite FTS5 Search Foundation (Phase 14)

Phase 14 builds a complete, local, offline SQLite FTS5 search
**foundation**: schema/migration, page and whiteboard text extraction,
incremental indexing, trash/restore/permanent-delete handling, a
rebuild/reconciliation path, Turkish/Unicode-safe tokenization, safe
query normalization, ranking, and snippets — behind a typed
`SearchRepository` API. It deliberately does **not** build any Phase 15
UI (no global search screen, no Cmd+K palette, no results list
component). Everything here is reachable only through
`useSearchRepository()` and direct repository calls today; nothing is
wired into the visible app yet.

## Why This Phase, and What It Reuses

Search was previously design-only (`docs/DATABASE_SCHEMA.md`'s original
`search_index` sketch). This phase implements it for real, reusing as
much existing infrastructure as possible rather than inventing a
parallel system:

- **Page text**: reuses `page_contents.plain_text`, already computed
  and persisted by every `savePageContent()` call via the existing
  `extractPlainText(blocks)` (`src/lib/pageContentCodec.ts`) — the
  canonical, always-fresh plain-text extractor already used elsewhere
  in the app. No new page-text-extraction code was written.
- **Whiteboard text**: whiteboards had no existing text extractor, so
  `src/lib/search/whiteboardTextExtraction.ts` is genuinely new — see
  "Whiteboard Text Extraction" below.
- **Migrations/repositories**: follows the exact same TypeScript-side
  pattern as every other repository in this app (`src/db/migrations/`,
  `src/repositories/`) — Rust (`src-tauri/src/`) is untouched by this
  phase; it never owned pages/whiteboards SQL and doesn't own search
  SQL either.

## FTS5 Capability Verification

This app has **two** SQLite engines in play, and they do not have
identical compiled-in feature sets:

1. **Production**: `@tauri-apps/plugin-sql` (JS) / `tauri-plugin-sql`
   (Rust) → `sqlx-sqlite` → `libsqlite3-sys`.
2. **Test-only**: `src/db/testing/nodeSqliteDriver.ts`, wrapping Node's
   built-in, experimental `node:sqlite` module.

**Production was verified, empirically, to have FTS5 compiled in.** A
temporary Rust probe (`rusqlite::Connection::open_in_memory()` —
`rusqlite` is already a project dependency, used by `backup.rs`) ran
`CREATE VIRTUAL TABLE t USING fts5(body)` and `PRAGMA compile_options`
successfully: SQLite 3.46.0, with `ENABLE_FTS5`, `ENABLE_FTS3`, and
`ENABLE_FTS3_PARENTHESIS` all compiled in. This alone only proves FTS5
exists in `rusqlite`'s own bundled SQLite build — not necessarily the
same build the production `sqlx-sqlite` driver uses — so it was
cross-verified via `Cargo.lock`: `sqlx-sqlite` (the actual production
driver's dependency) resolves `libsqlite3-sys` to the exact same locked
version (`0.30.1`) as `rusqlite`. Since `Cargo.lock` shows only **one**
`libsqlite3-sys` entry in the whole dependency graph, both crates share
the identical compiled SQLite build — proving FTS5 is available in the
real production database engine, not just an unrelated crate. The
temporary probe file
(`src-tauri/src/fts5_probe_test.rs` + a one-line `mod` addition to
`lib.rs`) was fully removed after this verification; it is not part of
the shipped code.

**`node:sqlite` was verified, empirically, to lack FTS5** at this
project's Node version (a direct `node -e` script running `CREATE
VIRTUAL TABLE t USING fts5(body)` against `node:sqlite` fails with
`"no such module: fts5"`). This is the reason `betterSqliteDriver.ts`
exists (see below) and the reason migration `0011` has to be
capability-aware (see "Migration Design" below) — without that, every
non-search repository test that boots a database through
`NodeSqliteDriver` would fail migration `0011` and, by extension, fail
outright, even though none of those tests touch search at all. This was
a real regression hit and fixed during this phase's own development
(310 test failures → 0), not a hypothetical.

## Test Infrastructure: A Third `SqlDriver`

`src/db/testing/betterSqliteDriver.ts` implements the existing
`SqlDriver` interface using `better-sqlite3` (new **devDependency
only** — see [DEPENDENCIES.md](DEPENDENCIES.md)), a synchronous native
SQLite binding confirmed via direct test to have real FTS5 support
(including correct Turkish/Unicode `unicode61` tokenization). This is
**not** a second production database system — every other repository's
tests keep using `NodeSqliteDriver` unchanged; `BetterSqliteDriver` is
used only by `src/lib/search/__tests__/` and
`src/repositories/__tests__/searchRepository.test.ts` /
`searchIndexing.test.ts`, via the parallel
`src/db/testing/createSearchTestDatabase.ts` (an exact mirror of
`createTestDatabase.ts`, swapping only the driver).

One behavioral difference required a fix:
`applySafetyPragmas.ts` issues write-form `PRAGMA` statements (e.g.
`PRAGMA foreign_keys = ON`) through `driver.select(...)` — `node:sqlite`
tolerates this, but `better-sqlite3`'s `Statement.all()` throws
`TypeError: This statement does not return data. Use run() instead` for
these specific statements. `BetterSqliteDriver.select()` catches
exactly that `TypeError` message and falls back to `.run()`, returning
`[]` — matching what every real caller of such a statement through
`select()` already does (the return value is never read for a
write-form `PRAGMA`).

## Schema Design

Migration `0011_search_fts5` (`src/db/migrations/0011_search_fts5.ts`)
creates three tables — see `docs/DATABASE_SCHEMA.md`'s
"`search_documents` / `search_documents_fts` / `search_index_meta`"
section for the exact column list. Key design decisions:

- **Repository-managed sync, not FTS5 external-content/triggers.**
  `search_documents_fts` is a plain (non-external-content) FTS5 table
  that `searchRepository.ts` writes to explicitly on every insert/
  update/delete. This was chosen over FTS5's own `content=`/trigger-sync
  feature for simpler crash consistency, simpler rebuild, and no risk of
  a trigger silently drifting out of sync with a future schema change —
  a small amount of explicit sync code in one file, rather than implicit
  trigger behavior spread across the schema.
- **Shared rowid.** `search_documents.id` (`INTEGER PRIMARY KEY`, i.e.
  SQLite's own rowid) is deliberately reused as
  `search_documents_fts`'s rowid, so a search hit joins back to its
  metadata with a plain, indexed `rowid = rowid` join — no separate
  foreign key column needed.
- **Namespaced document keys, never element ids.**
  `searchDocumentKey(entityType, entityId) => "<entityType>:<entityId>"`
  is keyed on the entity's own database row id — directly addressing a
  Phase 13-established fact that template-cloned whiteboards can share
  Excalidraw *element* ids (see
  [WHITEBOARD_RELEASE_READINESS.md](WHITEBOARD_RELEASE_READINESS.md)
  "Template instantiation and shared element ids"). Search identity is
  never ambiguous as a result.
- **Templates excluded from indexing.** `is_template = 1` whiteboard
  rows are never indexed — enforced at the single `indexWhiteboard`
  choke point in `searchIndexing.ts` (see below), not scattered across
  every template-producing repository method.

### Migration Design: Capability-Aware `up`

`Migration.up` (`src/db/migrations/types.ts`) normally stays a plain
`readonly string[]`, unchanged for migrations 1–10. It may now
alternatively be a function `(driver: SqlDriver) => Promise<void>` —
`migrationRunner.ts`'s execution loop branches on `typeof migration.up
=== "function"`. Migration `0011` is the one migration that uses this
form: it always creates the two plain tables
(`search_documents`, `search_index_meta`) unconditionally, and wraps
only the `CREATE VIRTUAL TABLE ... USING fts5(...)` statement in a
try/catch that re-throws anything except a `"no such module"` error —
in which case it silently skips creating the FTS5 table and the
migration still succeeds. This mirrors the same graceful-degradation
contract `detectSearchCapabilities`/`getIndexStatusImpl` already use at
runtime (report `"unavailable"`, never crash): a database missing FTS5
support gets `search` reporting empty results and
`state: "unavailable"` instead of blocking the whole app's startup —
which matters today only for the test-only `NodeSqliteDriver`
environment (production always has FTS5, verified above, so this catch
branch is never taken there; production behavior is unchanged by this
migration existing at all).

## Whiteboard Text Extraction

`src/lib/search/whiteboardTextExtraction.ts` — `extractWhiteboardSearchText`
does a single pass over a scene's `elements` array, reading only
`.type`, `.text`, `.name`, `.containerId`, and `.isDeleted`:

- `type === "text"` elements (free-standing text, shape-bound labels,
  connector labels, decision-branch labels, page-link card *visible*
  titles) contribute to `body`, deduplicated by exact identical line.
- `type === "frame" | "magicframe"` elements' `.name` contributes to
  `metadataText`, kept separate so a future ranking pass can weight
  organizational labels differently from primary content.
- Every other field is deliberately never read: `.id`, `.frameId`,
  `.groupIds`, `.boundElements`, **`.link`** (where a page-link card's
  raw `nexanote://page/<uuid>` URI lives), coordinates, `.version`,
  `.versionNonce`, `.customData`. Page-link privacy falls out of this
  by construction, not from a special case.
- Never throws: a non-array, `null`/`undefined`, or malformed input
  returns `{ body: "", metadataText: "" }`.

`extractWhiteboardSearchTextFromSceneJson(sceneJson)` wraps this with a
`JSON.parse` + shape check, also never throwing — invalid/corrupt
`scene_json` never crashes indexing.

## Query Normalization and Injection Safety

`src/lib/search/searchQueryNormalization.ts`:

- `normalizeSearchQuery(raw)` strips control characters (a
  `no-control-regex`-flagged-but-intentional pattern, explicitly
  annotated), collapses internal whitespace, trims, and bounds length
  to `MAX_SEARCH_QUERY_LENGTH` (200).
- `buildFts5MatchExpression(normalizedQuery)` tokenizes on whitespace
  and **individually double-quotes every token** (embedded quotes
  doubled), joining them with a plain space (FTS5's implicit `AND`
  between quoted phrases). This neutralizes every FTS5 special operator
  (`*`, `OR`, `AND`, `NOT`/`-`, `NEAR`, parentheses, `column:term`
  filters) as literal search text — typing `OR` searches for the literal
  word "OR", never triggers the operator. This phase deliberately does
  **not** expose any FTS5 operator syntax to users. The resulting
  expression string is still passed as a bound `?` parameter to
  `MATCH`, never concatenated into SQL text. See
  [SECURITY.md](SECURITY.md) "SQLite FTS5 Search Query Safety" for the
  full threat-model writeup, and `searchQueryNormalization.test.ts` /
  `searchRepository.test.ts` for tests against real SQL-injection-shaped
  and FTS5-operator-shaped strings run against a real FTS5 database.

## Ranking and Snippets

- **BM25 with explicit column weights**: `{title: 3.0, body: 1.0,
  metadataText: 0.5}`, computed as `-1.0 * bm25(search_documents_fts,
  3.0, 1.0, 0.5)` (FTS5's `bm25()` returns more-negative-is-better;
  negated so a higher `SearchHit.score` means more relevant — the more
  intuitive direction for a future UI). Results order by
  `score DESC, source_updated_at DESC, id ASC` for deterministic
  tie-breaking.
- **Safe snippets**: `SNIPPET_MATCH_START`/`SNIPPET_MATCH_END`
  (`src/lib/search/searchSnippet.ts`) are non-printable ASCII
  control-character sentinels fed into FTS5's `snippet()` function —
  never HTML tags. `parseSnippetMarkers()` strips them into
  `{ text, matches: SnippetMatchRange[] }`, designed so a future Phase
  15 UI highlights matches with plain React text nodes, never
  `dangerouslySetInnerHTML`.

## Change Detection, Rebuild, and Reconciliation

- **Content-hash change detection**
  (`src/lib/search/searchContentHash.ts`): SHA-256 over canonical JSON
  of `{entityType, title, body, metadataText}` only — deliberately
  excludes `sourceUpdatedAt`, so a timestamp-only change never forces
  reindexing, and (by construction, since the hash only covers extracted
  text) a whiteboard coordinate/zoom/selection-only scene edit never
  changes the hash either.
- **`rebuildIndex`/`reconcileIndex`** share one internal
  `syncDocuments(driver, documents)` routine — never duplicated between
  them. `documents` is treated as the full, authoritative set of
  entities that should currently be *actively searchable*: every
  provided document is upserted, and any existing active index row not
  present in the set is marked trashed (never permanently deleted by
  this routine — conservative, since a single document list can't by
  itself distinguish "legitimately trashed elsewhere" from "genuinely
  orphaned").
- **Concurrency guard**: an in-memory (per-repository-instance closure)
  `rebuilding` flag; a rebuild/reconcile already in flight causes the
  next call to reject with `SearchRebuildInProgressError` (an
  `AppError` with code `VALIDATION_FAILED`).
- **Trash/restore/permanent-delete semantics**: `markDocumentTrashed`
  deletes the FTS row (removed from active search) while keeping the
  `search_documents` metadata row (`is_deleted = 1`, so a later restore
  doesn't need to rediscover the entity from scratch); `upsertDocument`
  called again (on restore) always writes fresh content — see "The
  Nested-Transaction Bug" below for why this needed a real fix, not
  just documentation.

### The Nested-Transaction Bug (Found and Fixed This Phase)

Early in this phase's own test-writing, `syncDocuments` wrapped its
body in `withTransaction(driver, ...)` and then called
`upsertDocumentImpl`/`markTrashedImpl` — both of which **also**
independently wrapped themselves in `withTransaction(...)`. Plain
`BEGIN`/`COMMIT` (this app's transaction model — see
`src/db/transaction.ts`'s own doc comment: "no connection pooling,"
implicitly no nesting) does not support nesting, producing
`SqliteError: cannot start a transaction within a transaction` and
failing all 11 `rebuildIndex`/`reconcileIndex` tests. **Fixed** by
splitting each function into a non-transactional `*Core` function
(`upsertDocumentCore`, `markTrashedCore`) plus a thin
transaction-wrapping `*Impl` public entry point; `syncDocuments` (itself
already inside one transaction) now calls the `*Core` functions
directly, never a nested wrapper.

A second, related bug surfaced by the same test pass: restoring a
previously-trashed document (`existing.is_deleted === 1`, content
changed) executed `UPDATE search_documents_fts ... WHERE rowid = ?`
against a rowid that `markTrashedCore` had already deleted from the FTS
table — an `UPDATE` against a non-existent rowid is a silent no-op, not
an insert, so the restored document never became searchable. **Fixed**
by branching on `wasTrashed` in `upsertDocumentCore`: if the entity was
previously trashed, `INSERT` a fresh FTS row with the same stable
rowid; otherwise (an ordinary active-content update) `UPDATE` as before.

## Incremental Indexing (`searchIndexing.ts`)

`src/repositories/searchIndexing.ts` provides `withPageSearchIndexing`
and `withWhiteboardSearchIndexing` — decorators wrapping the existing
`PageRepository`/`WhiteboardRepository` implementations, never folding
search concerns into either repository directly. Every indexing call is
**best-effort**: wrapped in `safely(...)`, which catches and
`console.warn`-logs any failure rather than rethrowing — a transient
indexing failure (or an environment where migration `0011` left FTS5
unavailable) must never block or fail the primary page/whiteboard write
it's attached to.

- **Pages**: create/rename/move/restore/content-save call
  `indexPage(page)`, which re-reads `getPageContent(page.id)` for fresh
  `plainText`. `movePageToTrash` calls `markDocumentTrashed` instead.
  Pages have no permanent-delete path (confirmed via
  `grep -rn "DELETE FROM pages"` returning nothing outside migrations),
  so there is no permanent-delete hook to wire.
- **Whiteboards**: create/rename/scene-save/restore/
  createWhiteboardFromTemplate call `indexWhiteboard(whiteboard)`, which
  no-ops immediately if `whiteboard.isTemplate` — the single choke point
  that keeps every template-producing method
  (`saveWhiteboardAsTemplate`, `duplicateTemplate`, ...) correctly
  excluded from search without a per-method special case.
  `moveToTrash`/`deletePermanently` call `markDocumentTrashed`/
  `deleteDocumentPermanently` (guarded the same way for templates).

Covered by `src/repositories/__tests__/searchIndexing.test.ts` (14
tests) against a real `BetterSqliteDriver`-backed database — creation,
rename, content/scene save, trash, restore, permanent delete, template
exclusion, and "created-from-template" indexing the new ordinary board
rather than its source template.

## Wiring (`RepositoryContext.tsx`)

`BootstrapState`'s `"ready"` branch gained a `searchRepository: SearchRepository`
field; `useSearchRepository()` mirrors every other `use*Repository()`
hook's readiness contract (throws if called before `"ready"`). The real
bootstrap path constructs `createSearchRepository(driver)` once and
threads it into both `withPageSearchIndexing`/`withWhiteboardSearchIndexing`
so the page/whiteboard repositories exposed to the rest of the app are
already indexing-aware — no separate "remember to call the indexer"
step exists anywhere else in the codebase. `RepositoryProviderProps`
gained a matching `searchRepository?` test-only escape hatch
(`createStubSearchRepository()` mirrors every other stub repository's
`notImplemented(name)`-per-method pattern), used only when a test
injects its own `repository`/`whiteboardRepository` and therefore skips
the real bootstrap entirely.

## Known Limitations / Explicit Non-Goals This Phase

- **No Phase 15 UI.** No global search screen, no Cmd+K palette, no
  results list component, no keyboard-shortcut wiring. Everything here
  is reachable only via `useSearchRepository()` and direct repository
  calls.
- **No attachment-content indexing.** Only page plain-text and
  whiteboard scene text are indexed — attachment filenames/captions
  embedded in page blocks are already covered incidentally (via
  `extractPlainText`'s existing image/PDF/file/audio caption handling),
  but attachment *file contents* (PDF text, audio transcripts) are not
  indexed by this phase.
- **No `parentEntityId` filtering yet.** `SearchDocumentInput.parentEntityId`
  is captured (a whiteboard's embedding page, a page's parent page) but
  not queried against — reserved for a future "search within this page"
  filter.
- **No rebuild/reconcile scheduling.** `rebuildIndex`/`reconcileIndex`
  exist as callable repository methods; nothing calls them
  automatically on a schedule or at app startup in this phase. A future
  phase should decide the trigger (startup reconciliation, a manual
  "Rebuild search index" settings action, or both).
- **Migration failure semantics are unchanged, by design.** `getDb()`
  still throws (fatal) if any migration fails, and `AppBootstrap.tsx`
  still shows a blocking `StartupErrorScreen` for the whole app on any
  bootstrap failure — a pre-existing, all-or-nothing design this phase
  did not change. It doesn't need to: migration `0011` itself is now
  capability-aware (see "Migration Design" above) and never fails due to
  FTS5 unavailability, so this pre-existing behavior only matters for a
  genuine migration bug, exactly as it did before Phase 14.

## Testing Summary

| File | Tests | Covers |
|---|---|---|
| `searchQueryNormalization.test.ts` | 21 | normalization, FTS5 operator neutralization, Turkish/Polish text, SQL-injection-shaped strings |
| `searchSnippet.test.ts` | 12 | marker stripping, malformed markers, HTML-shaped text staying inert |
| `searchContentHash.test.ts` | 8 | determinism, per-field change detection, Unicode stability |
| `whiteboardTextExtraction.test.ts` | 18 | empty/malformed input, dedup, frame metadata, shared-element-id safety across template clones |
| `searchCapabilities.test.ts` | 4 | real FTS5-available vs. FTS5-unavailable detection against real drivers |
| `searchRepository.test.ts` | 45 | schema, upsert/trash/delete, search (ranking, filters, injection safety), rebuild/reconcile, concurrency guard |
| `searchIndexing.test.ts` | 14 | incremental indexing decorators for both repositories, including template exclusion |

All against real SQLite (via `BetterSqliteDriver`), never mocked SQL.
