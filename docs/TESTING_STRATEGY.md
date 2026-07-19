# NexaNote — Testing Strategy

## Offline Speech / Native Bridge Testing — **added for offline audio transcription**

The real native `Speech` framework (via `native/SpeechBridge.swift`) is
never touched by any automated test. Three layers, each with its own
fake:

- **Rust**: `src-tauri/src/speech.rs`'s `FakeSpeechEngine` (implements
  the `SpeechEngine` trait) substitutes for `NativeSpeechEngine` in all
  13 of that module's tests, plus DB-only pure-logic functions
  (`preflight_and_check_conflict`, `check_authorization`,
  `upsert_transcript`) tested against a plain in-memory
  `rusqlite::Connection` with no `AppHandle` at all.
- **Vitest**: `src/repositories/__tests__/transcriptRepository.test.ts`
  mocks `@tauri-apps/api/core`'s `invoke` (same pattern as every other
  repository test); `src/components/editor/__tests__/AudioBlock.test.tsx`
  injects a configurable `createStubTranscriptRepository` override.
- **Playwright**: `e2e/fixtures/inMemoryTranscriptRepository.ts` is a
  fully deterministic in-memory fake injected via `RepositoryProvider`'s
  `transcriptRepository` prop in `e2e/fixtures/harnessMain.tsx`
  (`?transcriptionUnsupported=1` selects the unsupported-language
  scenario) — see `e2e/audioTranscription.spec.ts`.

See [NATIVE_SPEECH_BRIDGE.md](NATIVE_SPEECH_BRIDGE.md#what-was-and-wasnt-verified)
for exactly what real-toolchain verification *was* performed (compile,
link, one real non-privacy-sensitive framework call) versus what
requires interactive GUI/computer-use tooling this environment doesn't
have (granting the permission dialog, real recognition of real audio).

## Unit Testing

- **Tool**: Vitest.
- Scope: pure domain logic (Zod schemas, entity helpers, sort/tree
  utilities), and any framework-independent business logic.
- Runs fully offline, no real SQLite file, no Tauri runtime needed.

## Rust Unit Testing — **added Phase 2C1**

- **Tool**: `cargo test` (`src-tauri/`), standard `#[cfg(test)] mod tests`.
- Scope so far: `src-tauri/src/attachments.rs`'s core storage logic
  (`store_image_bytes_in`). Deliberately factored to take a plain
  `&Path` for its images root rather than an `AppHandle`, specifically so
  it's testable against a real OS temp directory with **no Tauri runtime
  mocking at all** — no fake `AppHandle`, no `tauri::test` harness. Tests
  use the `image` crate itself to encode real PNG/JPEG/GIF/WebP fixtures
  in-memory, then verify the same function real imports go through:
  format/content validation, dimension limits, SHA-256 correctness,
  hash-sharded path shape, deduplication (byte-identical imports reuse
  the same physical file, no leftover staging files), and that unrelated
  files in the same directory are left alone.
- Run via `cargo test` from `src-tauri/` (or `cargo test --lib
  attachments` to scope to this module only).

**Phase A addition**: `src-tauri/src/db.rs` follows the same pattern — a
real temp on-disk SQLite file with the actual `pages`/`page_contents`
schema (not a mock), and includes a genuine multi-threaded concurrency
test (`concurrent_threads_creating_pages_never_corrupt_or_interleave_state`)
that spawns 8 real OS threads sharing one `Arc<Mutex<Connection>>` and
asserts zero lost/duplicated/orphaned rows plus a clean
`PRAGMA integrity_check` afterward. This is the actual guarantee Phase A
introduces (see [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md))
and it is only meaningfully testable at this layer — a JS-level
"concurrent" test using `Promise.all` proves nothing about real thread
concurrency, since Node is single-threaded.

**Phase B addition**: `attachments.rs` grew from 14 to 37 tests (image
tests unchanged; new tests for PDF signature/size validation, generic-
file text/ZIP-based validation, dangerous-binary rejection, dedup for
both new kinds, and the UUID-based path-resolution security model —
`verify_path_within_root`/`lookup_attachment_relative_path` — including a
real traversal-rejection test and a real temp-SQLite-backed lookup test).
Total crate test count: 49 (37 `attachments.rs` + 12 `db.rs`).

## Repository Testing

- Repository modules (`pageRepository.ts`, etc.) are tested against a real,
  ephemeral SQLite database (e.g. an in-memory or temp-file DB created fresh
  per test file), not mocked — because the primary risk in this layer is
  SQL correctness (joins, cascades, transactions), which a mock cannot
  verify.
- Each test suite runs migrations against a clean database before
  asserting on repository behavior, so tests double as a migration
  smoke-test.
- Covers: CRUD correctness, cascade deletes, transaction rollback on
  simulated failure, uniqueness/constraint violations, and FTS5 sync
  behavior once search exists.
- **Phase 1C additions**: `isFavorite` (true/false/nonexistent-id cases),
  `listTrashedPages` (filtering, deterministic ordering, cascade inclusion,
  restoration metadata), and a dedicated "favorite persistence through
  trash" suite confirming the policy documented in
  docs/DATABASE_SCHEMA.md — a trashed favorited page keeps its `favorites`
  row (excluded from `listFavorites`, visible via `isFavorite`) and
  reappears in `listFavorites` once restored.

## Migration Testing

- A dedicated test suite applies every migration in order against a fresh
  database and asserts the final schema matches expectations
  (`PRAGMA table_info`, `PRAGMA foreign_key_list`).
- Migrations are also tested for idempotency: running the migration runner
  twice in a row must not error or double-apply.

## Component Testing

- **Tooling (added Phase 1B)**: Vitest with a `jsdom` environment,
  `@testing-library/react`, `@testing-library/jest-dom`, and
  `@testing-library/user-event`. `src/testing/setupTests.ts` registers
  `afterEach(cleanup)` explicitly (Vitest doesn't inject Jest-style globals
  by default, so React Testing Library's automatic cleanup registration
  doesn't fire on its own — without this, one test's rendered DOM leaks
  into the next test in the same file).
- React component tests focus on components with real interaction logic
  (page tree expand/collapse, sidebar collapse, page creation, favorites/
  recents navigation) rather than trivial presentational components.
- **Two repository test-double strategies**, chosen per test:
  - `src/testing/createTestRepository.ts` — a real `PageRepository` backed
    by the same temp-file `NodeSqliteDriver` used by the Phase 1A
    repository tests. Used for anything exercising real create/read/list/
    trash/favorite/recent behavior end-to-end through the UI (most
    component and all routing/integration tests).
    Never opens the user's real database.
  - `src/testing/stubRepository.ts` — a `PageRepository` where every method
    throws unless overridden. Used only for narrow, isolated tests that
    need to force a specific loading/error state (e.g. "the tree never
    resolves" or "creating a page always fails") without depending on
    real SQL timing.
- `src/testing/renderWithProviders.tsx` wraps a component in a
  `MemoryRouter` + a `RepositoryProvider` given a test-injected repository
  — the same mechanism (`RepositoryProvider`'s `repository` prop) that lets
  `AppBootstrap`-level tests skip the real Tauri database bootstrap
  entirely by controlling a mocked `getDb()` instead.
- **`src/testing/renderApp.tsx` (added Phase 1C)**: renders the *full*
  route tree (`AppRoutes`, i.e. the real shell + sidebar + right panel +
  toast region) at a given path with a test-injected repository. Most
  Phase 1C page-management tests (rename, favorite, trash, restore) use
  this rather than mounting an isolated component, because those flows
  are inherently cross-cutting — a rename needs to be observed in the
  main title, the sidebar tree, the favorites list, and the recents list
  simultaneously, which only the full shell renders together.
- **Accessible-name collisions across regions**: the sidebar's Favorites
  and Recent sections are wrapped in `<section aria-label="Favorites">` /
  `<section aria-label="Recent">` (added in Phase 1C) specifically so
  tests can scope queries via `within(screen.getByRole("region", {name:
  "Favorites"}))` — a page that is both favorited and recently visited
  otherwise produces two links with the same accessible name, and a page
  that has a toast notification *and* an inline field/item error can
  produce two elements with `role="alert"` at once (both are legitimate,
  not a bug — see docs/ARCHITECTURE.md "Feedback mechanism"). Tests scope
  their queries (`within(...)`, `getAllByRole`) rather than assuming
  exactly one match whenever this can occur.

## BlockNote Under jsdom (Phase 2A)

jsdom has no real layout engine, so a mounted BlockNote/ProseMirror editor
throws on `document.elementsFromPoint is not a function` (used by
BlockNote's side-menu hover tracking, which listens for `mousemove` on
`document` for the lifetime of any mounted editor — including one left
over from a prior test's render, since it keeps listening even after
React unmounts it from the DOM until its own cleanup runs). `src/testing/
setupTests.ts` adds one narrow, documented polyfill —
`document.elementsFromPoint = () => []` — only if the environment doesn't
already have one. This does not fake real layout or rendering behavior;
it only prevents a missing-hit-test-API crash. It is the **only**
jsdom-vs-browser gap Phase 2A needed to work around; BlockNote otherwise
renders its real DOM structure under jsdom.

jsdom also cannot simulate real keystrokes into a `contenteditable`
element the way a browser does (there is no real editing-command
implementation behind it). Rather than fake typing with unreliable
`userEvent.type()` calls into ProseMirror's contenteditable,
`src/components/editor/BlockNoteEditor.tsx` exposes an
`onEditorReady?: (editor) => void` test-only prop; UI integration tests
(`src/components/editor/__tests__/BlockNoteEditor.test.tsx`) drive the
editor through its own public transaction API
(`insertBlocks`/`replaceBlocks`/etc.) instead — the exact same code path
a real keystroke ultimately produces (a ProseMirror transaction →
`onChange`), so this still exercises the real autosave/save/persistence
pipeline end-to-end, not a mock. Real keystroke-level interaction is
covered by the Playwright/WebKit suite below (added Phase 2B), not by
Vitest/jsdom.

## Browser-Level Test Strategy (Phase 2B)

Some defects are invisible to jsdom by construction — not because jsdom
is missing a specific API (that's the section above), but because they
depend on a real layout/style engine actually computing CSS. The Phase 2B
slash-menu keyboard bug was exactly this: the underlying `aria-selected`
state was always correct, and a jsdom test asserting on that attribute
alone would have passed even with the real bug present (a missing CSS
rule, invisible to jsdom since it never lays anything out or paints
anything). Only a real browser catches this class of bug.

**Phase B — a second, sharper reason emerged**: jsdom doesn't implement
`DOMMatrix`/real `<canvas>` rendering, which `pdfjs-dist`'s canvas module
touches unconditionally at import time. This isn't a "missing API in one
code path" problem — it means jsdom is *structurally incapable* of
exercising real PDF.js document loading, page rendering, or text
extraction, no matter how the test is written. `src/lib/pdf/loadPdfjs.ts`'s
dynamic-import boundary is what's mocked in Vitest component tests
(`src/components/editor/__tests__/PdfAndFileBlock.test.tsx`); genuine
PDF.js execution — real document parsing, real canvas rendering, real
text extraction and search — is verified exclusively by Playwright
(`e2e/fileAttachments.spec.ts`, real WebKit), against real (small,
generated, verified-parseable) PDF fixtures. See
[PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Lazy Loading" and "Tests".

**Setup**: `@playwright/test` (dev dependency), configured in
`playwright.config.ts` for **WebKit only** — Tauri's macOS window is a
WKWebView, so WebKit is the engine closest to what users actually run
(Chromium/Firefox are not installed for this project). The config starts
`npm run dev -- --port 1430` automatically as its `webServer`. Run with
`npm run test:e2e`; specs live in `e2e/*.spec.ts`.

**Fixture**: `e2e/fixtures/harness.html` + `harnessMain.tsx` mount the
real app shell (`AppRoutes`, real `BlockNoteEditor`, real `App.css`) with
an in-memory stub repository (`createStubRepository`) — no Tauri IPC, no
SQLite, never the user's real database. This is a **permanent** fixture
(unlike the ad-hoc diagnostic `.mjs` scripts used only during the initial
bug investigation, which were deleted once their findings became
permanent assertions in the `.spec.ts` files).

**Phase 2C1 addition**: `e2e/fixtures/fakeTauriInternals.ts` simulates
`window.__TAURI_INTERNALS__` for attachment tests — Playwright drives a
plain WebKit browser, not an actual Tauri window, so `@tauri-apps/api`'s
`invoke`/`convertFileSrc`/`appDataDir`/`join` calls would otherwise fail
outright (there is no real IPC bridge to answer them). The simulation
implements the *same logic* as the real Rust command
(`src-tauri/src/attachments.rs`) using real Web APIs —
`crypto.subtle.digest` for actual SHA-256, an `Image` element for real
decode-based dimensions, magic-byte sniffing for format detection — so
these tests exercise genuine content validation, not a rubber-stamped
mock that would pass regardless of what bytes were sent. Paired with
`e2e/fixtures/inMemoryAttachmentRepository.ts` (a real create/get/list
implementation backed by a `Map`, mirroring the SQLite-backed repository's
contract). Both files are test-only — the real app never imports them.

**What this suite covers that Vitest/jsdom cannot**: real computed CSS
(the slash-menu selection-visibility bug), real floating-ui overlay
positioning, real focus/keyboard event routing through the actual browser
input pathway, and real `getComputedStyle` comparisons (e.g. asserting
hover and keyboard-selection remain visually distinct colors). See
docs/EDITOR_ARCHITECTURE.md "Slash-Menu Keyboard Bug — Root Cause and
Fix" for the full incident writeup, and "Browser Test Fixture and
Playwright Suite" for what each spec file covers.

**What this suite does not cover**: real native Tauri IPC (the fixture
uses a stub repository, never a Tauri-backed one), and real physical
keyboard/OS-level input — Playwright's keyboard events are synthetic
(standards-compliant `KeyboardEvent`s dispatched through the browser's own
input pipeline, not OS-level key injection). Native Tauri WKWebView
verification was attempted separately via AppleScript System Events but
was inconclusive in this sandboxed environment — see
docs/EDITOR_ARCHITECTURE.md "Known Limitations (Phase 2B)".

## End-to-End Testing

- **Tool**: Playwright, driving the built Tauri app (via Tauri's WebDriver
  support) once there is a real user flow worth covering end-to-end (e.g.
  "create a page, rename it, nest a child, delete it, restore it from
  Trash").
- E2E tests run against a disposable app data directory (an override data
  dir path for test runs), never the developer's real NexaNote data.
- Not required to exist before Phase 1 is functionally complete; introduced
  once there's a stable shell to automate against.
- **Distinct from "Browser-Level Test Strategy" above**: the Phase 2B
  Playwright suite (`e2e/*.spec.ts`) drives the app shell in a plain
  browser (WebKit) against a stub repository — it verifies UI/CSS/keyboard
  behavior, not real Tauri IPC. True Tauri WebDriver E2E (this section,
  still not implemented) would additionally exercise the real Rust
  backend/SQLite through Tauri's own automation bridge. Both are useful;
  they answer different questions and neither replaces the other.

## File-System Testing

- Attachment/file-storage logic (Phase 3+) is tested against a temp
  directory standing in for the app data directory, verifying: relative
  paths are stored correctly, path-traversal attempts are rejected,
  duplicate-hash detection works, and orphan cleanup only touches expected
  files.

## Document Tools Testing — **PDF Merge implemented this session**

- Rust logic (`src-tauri/src/document_tools/`) is tested with real,
  hand-built minimal PDFs generated in-test via `lopdf` itself (no real
  user PDF fixtures) — real merges, real page-count assertions, real
  re-parse-after-save round-trips, not mocks.
- The Playwright suite (`e2e/documentToolsPdfMerge.spec.ts`) reuses the
  existing small hand-built fixture PDFs (`e2e/fixtures/sample.pdf`,
  `no-text.pdf`, `sample-multipage.pdf`, `invalid.pdf`) rather than
  adding new ones, and mocks only the Tauri IPC boundary
  (`e2e/fixtures/fakeTauriInternals.ts`'s `pdf_quick_info`/`pdf_merge`
  — a real `%PDF-` signature + `/Encrypt` + page-count-marker check
  against the real fixture bytes, not a hardcoded stub response),
  exactly like every other Playwright fixture in this suite.

## Version History and Recovery Testing — **implemented Phase C**

See [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md)
"Migration/Rust/Vitest/Playwright Tests" and
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) "Tests" for the full,
current breakdown. Summary: `src/db/__tests__/migration0005.test.ts` (13),
Rust unit tests in `src-tauri/src/db.rs` and `src-tauri/src/backup.rs`
(automatic-version dedup/cooldown/retention with backdated timestamps
rather than real 5-minute waits, restore atomicity/rollback, an 8-thread
concurrent-saves test, SQLite online-backup + archive round-trip + traversal/
corruption/format-version rejection), Vitest repository/hook tests against a
real temp SQLite database, React integration tests for
`VersionHistoryPanel`/`RecoveryBanner`/`BackupsView` with injected stub
repositories, and a Playwright suite
(`e2e/versionHistoryAndBackups.spec.ts`) using an in-memory fixture
repository (`e2e/fixtures/inMemoryVersionRepository.ts`,
`inMemoryRecoveryRepository.ts`, `inMemoryBackupRepository.ts`) with **no
automatic-snapshot cooldown**, specifically so browser tests never need to
wait out (or fake-clock around) the real 5-minute cooldown — that timing is
verified at the Rust/Vitest layer only, where test timestamps can be
controlled directly.

## Backup and Restore Testing

- **Backup creation and verification are implemented and tested as of
  Phase C** — see above and
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). The original plan
  below (creating a populated temp database + attachments tree, running
  backup, corrupting/deleting the "live" copy, running restore, and
  asserting the restored state matches the original) remains accurate for
  a **future** restore feature — restore itself is not implemented in
  Phase C, so that half of this plan has no code to test yet. See
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#known-limitations).

## Test Database Strategy

- Tests never touch the real macOS app data directory
  (`~/Library/Application Support/com.onurusalan.nexanote/`).
- **As implemented in Phase 1A**: the production code path
  (`src/db/client.ts`) talks to SQLite through `@tauri-apps/plugin-sql`,
  which only works inside a running Tauri webview (it's an IPC bridge to
  the Rust host) — there is no Tauri runtime under Vitest/Node. To still
  test against *real* SQLite rather than a mock, all SQL access is written
  against a small `SqlDriver` interface (see docs/ARCHITECTURE.md), and
  tests use `NodeSqliteDriver` (`src/db/testing/nodeSqliteDriver.ts`), which
  wraps Node's built-in `node:sqlite` — the same SQL engine, a different
  binding, with no Tauri runtime involved.
- `src/db/testing/createTestDatabase.ts` creates a fresh on-disk SQLite file
  in a unique `mkdtemp` temp directory per test file (not `:memory:`,
  specifically so WAL mode — a real production setting — is exercised, not
  skipped), applies the same safety pragmas as production, and runs the
  same migrations as production. `cleanup()` closes the connection and
  removes the temp directory.
- Migrations are the only way test databases get their schema — no
  hand-written test-only schema SQL that could drift from production
  migrations.
- **Known limitation**: `node:sqlite` is an experimental Node API as of
  this writing (Node emits an `ExperimentalWarning` on first use in the
  test run). It is never imported from production application code — only
  from test files and `src/db/testing/`. If Node's API surface for
  `node:sqlite` changes in a breaking way in a future Node release, only
  `NodeSqliteDriver` needs to change; no production or repository code
  depends on it.
- **Phase 1B update**: the global Vitest environment switched from `node`
  to `jsdom` (`vitest.config.ts`) so React component tests can render into
  a simulated DOM. `node:sqlite`/`node:fs`/`node:os`/`node:path` remain
  fully usable under the `jsdom` environment (it only shims `window`/
  `document`; Node's own module resolution is unaffected), so the existing
  72 Phase 1A repository/migration tests continue to pass unmodified under
  the new environment.

## Mocking Rules

- Do not mock the SQLite layer in repository tests — use a real (temp)
  database, per [ARCHITECTURE.md](ARCHITECTURE.md) principle that
  repositories are the SQL boundary and need real verification.
- Mocking is acceptable for: Tauri plugin calls in component-level tests
  where the point is UI behavior, not persistence; and for isolating a unit
  under test from unrelated, already-separately-tested modules.
- Never mock in a way that would let a test pass while the real
  integration (e.g. a foreign key cascade) is actually broken.

## Minimum Checks Required Before Completing Each Phase

For every phase in [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md):

1. `npm run build` succeeds (TypeScript strict-mode compiles with no errors).
2. All Vitest unit and repository tests pass.
3. Migrations for the phase apply cleanly to a fresh database and are
   idempotent.
4. Any new Playwright E2E flow introduced by the phase passes.
5. No new `any` types introduced without a documented, unavoidable reason.
6. No SQL string literals found outside the repository layer (spot-checked).
7. `npm run tauri build` still produces a working bundle (build health,
   not necessarily run every single phase, but before any release-labeled
   milestone).

## Known Gap: Tauri Capability/ACL Enforcement Is Not Covered by `npm run test`

Repository tests deliberately run against `NodeSqliteDriver`
(`src/db/testing/nodeSqliteDriver.ts`), a direct Node SQLite binding, not
the real `TauriSqlDriver` — the latter requires a running Tauri webview's
IPC bridge, which doesn't exist under Vitest/Node. This is what makes
repository tests fast and isolated, but it also means **no automated test
in this suite exercises Tauri's capability/ACL enforcement**
(`src-tauri/capabilities/*.json`). A capability misconfiguration (e.g. a
missing `sql:allow-execute` permission) is invisible to `npm run test` by
construction.

`src/app/__tests__/tauriCapabilities.test.ts` (added during a Phase 1
hotfix investigation — see docs/ARCHITECTURE.md "Runtime Diagnostics")
statically validates the capability JSON's *shape* (required permissions
present, correct window target, no unexpected broad grants). It is a
regression guard against someone editing that file incorrectly, **not** a
substitute for real runtime verification — only actually running
`npm run tauri dev`/`build` and exercising a write through the real app
can confirm capability enforcement is actually working end to end.

## Known Gap: `@tauri-apps/plugin-sql`'s Connection Pool Is Not Covered by `npm run test` Either

A second, more serious gap in the same family: `NodeSqliteDriver` is a
single, synchronous connection, so it also cannot reproduce
`@tauri-apps/plugin-sql`'s real connection-pooling behavior (a genuine
production bug — see docs/ARCHITECTURE.md "Runtime Diagnostics — Part 2"
— where separate `execute()` calls within one manually-managed transaction
could land on *different* pooled connections under real concurrent app
activity, breaking `BEGIN`/`COMMIT` atomicity). No Node-based test, however
thorough, can catch this class of bug, because it depends on the real
plugin's Rust-side `sqlx::Pool` behavior under real IPC concurrency.

`src/db/__tests__/callQueue.test.ts` unit-tests the actual fix
(`CallQueue`, which `TauriSqlDriver` now routes every call through) in
isolation, including a test that models the real pooled-backend failure
mode directly (a fake backend that throws the exact
`"cannot commit - no transaction is active"` error when it detects two
calls overlapping) and confirms serialization prevents it. This is a
regression test for the *serialization property* the fix relies on — it
is **not** a substitute for real-runtime verification of the actual
`@tauri-apps/plugin-sql` pool behavior, which was (and can only be)
confirmed by running the real app.

**Phase A note**: this gap is now *closed*, not just documented, for the
two operations where it mattered most (`createPage`, `restorePage`) — they
no longer go through the pool at all, so there is nothing left for this
gap to affect for them; see [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md)
and the Rust-layer concurrency test noted above. Every remaining
single-statement operation is unaffected by this gap by construction (a
lone statement is atomic on whichever connection it lands on), so this
section's remaining scope is now purely "the pool's actual behavior
matches the assumptions above," which still can only be confirmed by
running the real app.

## Phase D.2: `localStorage`-Backed Preference Testing Pattern

Both the theme store (Phase D.1) and the workspace preferences store
(Phase D.2) are Zustand singletons that do real work at *module load
time* (reading `localStorage`, and for the theme store, subscribing to
`matchMedia`'s "change" event). Two consequences for tests:

1. Any test file that imports `workspacePreferencesStore` or its
   consumers (e.g. `BlockNoteEditor.tsx`, which pulls it in transitively)
   must reset the singleton's in-memory state in `beforeEach` —
   `useWorkspacePreferencesStore.setState({ ...DEFAULT_WORKSPACE_PREFERENCES })`
   — since `localStorage.clear()` alone only clears *persisted* state,
   not the already-initialized in-memory store shared across tests in
   the same file.
2. jsdom has no `window.matchMedia` implementation at all (it throws
   "not implemented"). A polyfill in `src/testing/setupTests.ts` (added
   in Phase D.1, reused unchanged for D.2) provides a default
   `matches: false` real `EventTarget`, so importing either store never
   fails at import time regardless of whether the specific test cares
   about theme/motion behavior.

`src/settings/__tests__/workspacePreferencesStore.test.ts` follows the
same fresh-module-instance pattern as `src/state/__tests__/themeStore.test.ts`
(Phase D.1) only where a test needs to control the *initial* read (not
needed for workspace preferences, since none of its fields depend on
`matchMedia` at load time the way theme's `"system"` default does) —
otherwise it operates directly on the shared singleton with explicit
`beforeEach` resets, which is simpler when fresh-module isolation isn't
required.
