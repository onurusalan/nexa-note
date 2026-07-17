# NexaNote — Phase 1 Implementation Plan

## Phase 1A Implementation Note (persistence foundation — complete)

Phase 1A implemented the persistence foundation described across Tasks
1–5 below (dependencies, SQLite init/migrations, domain types, page
repository, Trash/favorites/recents), **without any of Phase 1's UI**
(Tasks 6–12 are still entirely unstarted). Actual structure:

- `src/db/sqlDriver.ts`, `tauriSqlDriver.ts`, `testing/nodeSqliteDriver.ts`,
  `transaction.ts`, `pragmas.ts`, `migrationRunner.ts`, `migrationError.ts`,
  `client.ts`, `migrations/0001_init.ts` — persistence + migration
  infrastructure. See docs/ARCHITECTURE.md ("`SqlDriver` abstraction") for
  why two driver implementations exist.
- `src/domain/common.ts`, `errors.ts`, `page.ts` — domain types, Zod
  schemas, typed `AppError` subclasses.
- `src/repositories/pageRepository.ts` — the single `PageRepository`
  implementing all Phase 1A operations (create/read/list/rename/move,
  Trash/restore, favorites, recents, tree building).
- `src/App.tsx` — minimal addition only: calls `getDb()` on mount and
  renders a loading/ready/error status line. No sidebar, tree, routing, or
  page UI — those remain Phase 1B+.

**Trash and Restore Policy (decided in Phase 1A)**: trashing a page cascades
`is_trashed`/`trashed_at` to all of its descendants in one transaction
(policy "A" from the two options considered — parent and descendants
trashed together, rather than descendants remaining independently
active/inactive). Restoring a page cascades restoration back through that
same subtree. If a restored page's original parent no longer exists or is
itself still trashed, the page falls back to root (`parent_id = NULL`)
rather than staying attached to an unavailable/trashed parent. Both
`movePageToTrash` and `restorePage` are idempotent no-ops when called on a
page already in the target state.

**Sibling Ordering Policy (decided in Phase 1A)**: `pages.position` and
`favorites.position` use a simple append-at-end integer strategy —
`COALESCE(MAX(position), -1) + 1` among siblings sharing the same
`parent_id` (or globally, for favorites). There is no fractional/gap-based
indexing and no drag-and-drop reordering yet; reordering UI is Phase 1B+
and may require revisiting this strategy (a candidate future ADR) once
arbitrary reordering (not just append) is needed.

**Known limitations carried out of Phase 1A** (see also
docs/TESTING_STRATEGY.md and docs/DEPENDENCIES.md):

- No permanent purge (hard delete) — Trash is soft-delete only, by design
  for this phase.
- No cap on `recent_pages` row count; `listRecentPages` limits the *query*
  (default 50, max 200, Zod-validated) but does not prune old rows.
- `page_contents.content_json` holds only an empty placeholder (`"[]"`);
  the real BlockNote document shape lands in Phase 2.
- The test-only `NodeSqliteDriver` depends on Node's experimental
  `node:sqlite` API; production code never imports it.
- No React UI beyond the startup status line — Tasks 6–12 (shell, routing,
  page tree, create/rename/trash/favorites/recent UI, loading/empty/error
  states) are unstarted.


Phase 1 goal (from [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)): a working
application shell with real SQLite-backed pages supporting unlimited
nesting, navigation, Trash, favorites, and recents — **no rich editor, no
attachments, no databases, no calendar, no formulas, no reminders, no AI, no
cloud sync, no auth.**

Tasks are ordered by dependency. Each should be committed as a working,
buildable state.

---

### Task 1 — Install Phase 1 dependencies

- **Objective**: Add the minimum libraries Phase 1 actually needs.
- **Files likely to change**: `package.json`, `package-lock.json`,
  `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`.
- **Dependencies**: none (first task).
- **Packages**: `@tauri-apps/plugin-sql` (+ Rust `tauri-plugin-sql` crate),
  `zod`, `zustand`, `tailwindcss` + its Vite plugin, `vitest`, `uuid` (or
  rely on `crypto.randomUUID()` — prefer the latter, see
  [DEPENDENCIES.md](DEPENDENCIES.md)). shadcn/ui is initialized via its CLI
  once Tailwind is in place (only the components actually used are added).
- **Validation steps**: `npm install` succeeds; `npm run build` still
  succeeds; app still launches via `npm run tauri dev`.
- **Tests**: none yet (infrastructure task).
- **Completion condition**: all packages present, no build breakage.

### Task 2 — SQLite initialization and migration runner

- **Objective**: Establish the app's single SQLite connection and a
  numbered-migration system applied on startup.
- **Files likely to change**: `src/db/client.ts` (opens the DB via
  `@tauri-apps/plugin-sql`), `src/db/migrationRunner.ts`,
  `src/db/migrations/0001_init.sql` (creates `schema_migrations`, `pages`,
  `page_contents`, `favorites`, `recent_pages`, `application_settings` per
  [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)).
- **Dependencies**: Task 1.
- **Validation steps**: fresh app launch creates `nexanote.db` in the app
  data directory with all Phase 1 tables; relaunching does not re-apply or
  error.
- **Tests**: migration test — apply migrations to a fresh temp DB, assert
  schema via `PRAGMA table_info`; idempotency test — run runner twice.
- **Completion condition**: migration tests pass; `schema_migrations`
  correctly records applied versions.

### Task 3 — Domain types and Zod schemas

- **Objective**: Define `Page` and related types with Zod validation,
  independent of storage.
- **Files likely to change**: `src/domain/page.ts`, `src/domain/common.ts`
  (shared UUID/timestamp schemas).
- **Dependencies**: Task 1 (Zod installed).
- **Validation steps**: `npm run build` (strict TypeScript) passes with no
  `any`.
- **Tests**: Vitest unit tests validating schema accepts well-formed data
  and rejects malformed data (missing title default, bad UUID, etc.).
- **Completion condition**: domain module has no dependency on React or
  Tauri; tests pass.

### Task 4 — Page repository (core CRUD + nesting)

- **Objective**: Implement `pageRepository.ts`: create, rename, get by id,
  get children, get tree, move (change `parent_id`), all SQL-in-one-place.
- **Files likely to change**: `src/repositories/pageRepository.ts`.
- **Dependencies**: Tasks 2, 3.
- **Validation steps**: manual smoke test via a temporary dev script or the
  app itself once Task 6 UI exists.
- **Tests**: repository unit tests against a real temp SQLite DB — create
  root page, create nested child, rename, move, verify unlimited nesting
  (e.g. 10+ levels deep), verify `sort_order` behavior among siblings.
- **Completion condition**: all repository tests pass; no SQL outside this
  file.

### Task 5 — Trash, favorites, and recents repository operations

- **Objective**: Extend the repository layer with soft-delete/restore,
  permanent purge (cascade), favorite/unfavorite, and recent-page tracking.
- **Files likely to change**: `src/repositories/pageRepository.ts` (or
  split into `trashRepository.ts` / `favoriteRepository.ts` /
  `recentPagesRepository.ts` if it keeps the file focused — decide based on
  size at implementation time).
- **Dependencies**: Task 4.
- **Validation steps**: N/A beyond tests (backend-only task).
- **Tests**: soft-delete sets `is_trashed`/`trashed_at` and excludes the
  page from default tree queries; restore clears both fields; permanent
  purge cascades to children and related tables in one transaction;
  favorite/unfavorite round-trips; recent-pages cap (e.g. keep latest 50) is
  enforced.
- **Completion condition**: all repository tests pass, including a
  transaction-rollback test (simulated failure mid-purge leaves no partial
  state).

### Task 6 — Application shell layout

- **Objective**: Three-column responsive desktop layout (collapsible
  sidebar, page tree/list column, main content column) using Tailwind +
  shadcn/ui primitives, with no real data wired in yet.
- **Files likely to change**: `src/App.tsx`, `src/components/layout/Shell.tsx`,
  `src/components/layout/Sidebar.tsx`, `src/index.css` (Tailwind entry).
- **Dependencies**: Task 1 (Tailwind/shadcn installed).
- **Validation steps**: `npm run tauri dev`, resize window, confirm sidebar
  collapses/expands, layout stays usable at small window sizes.
- **Tests**: none required beyond a basic render test if component tests
  are introduced this early (optional).
- **Completion condition**: shell renders with static placeholder content
  and is visually reviewed in the running app.

### Task 7 — Routing between pages

- **Objective**: Client-side routing so a page's UUID maps to a URL/route
  the shell can render, with browser-style back/forward navigation within
  the app.
- **Files likely to change**: `src/routes/` (or chosen router setup),
  `src/App.tsx`.
- **Dependencies**: Task 6.
- **Validation steps**: navigating between two seeded pages updates the
  displayed content and the route; back/forward works.
- **Tests**: basic routing test if feasible; otherwise manual validation
  logged.
- **Completion condition**: navigation is driven by page id in the route,
  not component-local state.

### Task 8 — Page tree component (sidebar)

- **Objective**: Render the real page hierarchy from the repository,
  supporting expand/collapse of nested pages, and selecting a page to
  navigate to it.
- **Files likely to change**: `src/components/PageTree/PageTree.tsx`,
  `src/hooks/usePageTree.ts` (reads via repository, not direct SQL).
- **Dependencies**: Tasks 4, 6, 7.
- **Validation steps**: create nested pages (via Task 9 UI or a temporary
  seed script), confirm the tree renders correct nesting and expand/collapse
  works.
- **Tests**: component test for expand/collapse and selection behavior
  (data mocked at the hook boundary, not via a real DB in component tests).
- **Completion condition**: tree reflects live repository data.

### Task 9 — Page creation and renaming UI

- **Objective**: "New page" action (root or nested under a selected page)
  and inline rename.
- **Files likely to change**: `src/components/PageTree/` (new-page button,
  context menu), `src/components/PageHeader/TitleEditor.tsx`.
- **Dependencies**: Tasks 4, 8.
- **Validation steps**: create a page from the sidebar and as a child of an
  existing page; rename a page and confirm it persists after app restart.
- **Tests**: component test for rename interaction (calls repository
  function on blur/enter, not on every keystroke).
- **Completion condition**: created/renamed pages persist across restart.

### Task 10 — Delete to Trash and restore UI

- **Objective**: UI to soft-delete a page (with confirmation) and a Trash
  view listing trashed pages with a restore action.
- **Files likely to change**: `src/components/PageTree/` (delete action),
  `src/routes/trash.tsx` (or equivalent), `src/components/Trash/TrashList.tsx`.
- **Dependencies**: Tasks 5, 8.
- **Validation steps**: delete a page, confirm it disappears from the main
  tree and appears in Trash; restore it, confirm it reappears in its
  original location (or a sensible fallback if its parent was also
  trashed — decide and document the exact rule during implementation).
- **Tests**: component test for the delete confirmation flow; repository
  tests already cover the underlying data behavior (Task 5).
- **Completion condition**: delete/restore is fully round-trippable through
  the UI.

### Task 11 — Favorites and Recent pages UI

- **Objective**: Sidebar sections for Favorites and Recent, backed by the
  Task 5 repository functions.
- **Files likely to change**: `src/components/Sidebar/FavoritesSection.tsx`,
  `src/components/Sidebar/RecentSection.tsx`.
- **Dependencies**: Tasks 5, 8.
- **Validation steps**: favoriting a page adds it to the Favorites section
  and persists after restart; visiting pages populates Recent in the
  correct (most-recent-first) order.
- **Tests**: component tests for both sections with mocked repository data.
- **Completion condition**: both sections reflect live, persisted data.

### Task 12 — Loading, empty, and error states

- **Objective**: Explicit UI states for: page tree loading, no pages yet
  (empty workspace), a page failing to load, Trash empty, Favorites empty.
- **Files likely to change**: relevant components from Tasks 8–11 gain
  loading/empty/error branches; a shared `src/components/ui/EmptyState.tsx`
  and error boundary component.
- **Dependencies**: Tasks 8–11.
- **Validation steps**: manually simulate each state (fresh empty DB,
  forced repository error) and confirm the UI never shows a blank
  screen or unhandled exception.
- **Tests**: component tests asserting each state renders given the
  corresponding data/error condition.
- **Completion condition**: no path through Phase 1's UI can render blank
  or crash on missing/erroring data.

### Task 13 — Repository unit test suite completion and cleanup

- **Objective**: Ensure full repository test coverage exists for every
  operation introduced in Tasks 4–5, and that the migration test suite from
  Task 2 still passes against the final Phase 1 schema.
- **Files likely to change**: `src/repositories/__tests__/`,
  `src/db/__tests__/`.
- **Dependencies**: all prior tasks.
- **Validation steps**: `npx vitest run` — all green.
- **Tests**: this task's output *is* the test suite.
- **Completion condition**: all Phase 1 acceptance criteria below are met.

---

## Phase 1B Implementation Note (application shell and page navigation — complete)

Phase 1B implemented Tasks 6–11 (application shell, sidebar collapse,
routing, database-backed page tree, root/nested page creation, favorites
and recents as read-only sections) and part of Tasks 12 (loading/empty/
error states for everything built so far). **Task 9's rename UI, Task 10's
delete/restore UI, and the remaining polish in Task 12/13 are still not
implemented** — see "Explicitly Deferred" below.

Actual structure:

- `src/app/RepositoryContext.tsx`, `AppBootstrap.tsx`, `StartupScreen.tsx`,
  `AppRouter.tsx`, `AppRoutes.tsx`, `CurrentPageContext.tsx` — bootstrap,
  routing, and the single-fetch-per-page-view coordination described in
  docs/ARCHITECTURE.md.
- `src/state/uiStore.ts` (Zustand: sidebar/right-panel collapsed,
  expanded page ids), `src/state/dataVersionStore.ts` (Zustand:
  `pagesVersion`/`recentVersion` refresh counters — see docs/ARCHITECTURE.md
  "Data Refresh Strategy").
- `src/hooks/usePageTree.ts`, `useFavorites.ts`, `useRecentPages.ts`,
  `usePage.ts`, `useCreatePage.ts` — the data-loading/mutation hooks
  components use instead of touching the repository directly.
- `src/components/layout/{AppShell,Sidebar,SidebarHeader,RightContextPanel}.tsx`,
  `src/components/pageTree/{PageTree,PageTreeItem}.tsx`,
  `src/components/sidebar/{FavoritesSection,RecentPagesSection}.tsx`,
  `src/views/{HomeView,PageView}.tsx`.
- `src/components/ui/*` — hand-built primitives (Button, IconButton,
  Tooltip, SectionHeader, ScrollArea, Skeleton, EmptyState, ErrorState,
  LoadingState), not the full shadcn/ui generated set.
- `src/lib/errorMessages.ts` (safe user-facing error mapping + non-sensitive
  dev logging), `src/lib/uuid.ts`, `src/lib/pageTreeUtils.ts`.
- `src/testing/{createTestRepository,stubRepository,renderWithProviders,setupTests}.ts`
  — Phase 1B's test infrastructure.

**Sibling ordering, Trash policy**: unchanged from Phase 1A (append-at-end
`position`, cascade trash/restore) — Phase 1B added no new mutation
behavior in the repository layer, only UI on top of what already existed.

**No rename or delete/restore UI**: `renamePage`, `movePageToTrash`, and
`restorePage` already exist in `PageRepository` (Phase 1A) but Phase 1B
deliberately exposes none of their controls in the UI, per the explicit
Phase 1B scope restriction — page titles are read-only, and there is no
Trash screen.

## Explicitly Deferred to Phase 1C

- Page renaming UI (title is read-only in Phase 1B).
- Delete-to-Trash and restore UI (no Trash screen; repository methods exist
  but are unused by the UI).
- Favorite add/remove controls (favorites are read-only/navigation-only).
- Drag-and-drop page reordering or moving existing pages between parents.
- Settings UI.
- The block editor, attachments, PDF, databases, calendar, search, and
  every other feature already excluded from all of Phase 1 per
  docs/FEATURE_ROADMAP.md.

## Phase 1 Acceptance Criteria

- [ ] `npm run build` and `npm run tauri build` succeed.
- [ ] All Vitest tests pass (`npx vitest run`).
- [ ] User can create a root page and nest pages at least 5+ levels deep.
- [ ] User can rename any page; the name persists after restart.
- [ ] User can delete a page to Trash and restore it.
- [ ] User can favorite/unfavorite a page; Favorites persists after restart.
- [ ] Recently visited pages appear in the Recent list, most recent first.
- [ ] Navigating between pages updates the route and content correctly.
- [ ] Loading, empty, and error states are visibly handled, not blank.
- [ ] No SQL string exists outside `src/repositories/` and `src/db/`.
- [ ] No `any` type introduced without a documented reason.
- [ ] BlockNote, attachments, PDF, database, calendar, formula, reminder,
      AI, cloud-sync, and auth code are all absent from the diff.
