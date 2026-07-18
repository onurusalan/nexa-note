# Version History Architecture (Phase C)

Local page version history: automatic and manual snapshots, read-only preview, a
practical difference summary, and a guarded restore flow with an automatic
undo-safety snapshot. Fully offline — no network calls, no cloud storage.

See also [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) (crash/interrupted-session
recovery drafts and whole-application backups — a related but distinct system),
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md) (the transactional
boundary this feature is built on), and [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
(exact table DDL).

## What This Is Not

Not implemented in this phase (see [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md) for
where these are tracked):

- Character-level diffs (a practical block/word/attachment-count summary is used
  instead — see "Version Comparison" below).
- A rich, fully-interactive read-only editor preview (plain-text preview is used
  instead — see "Preview Architecture" below).
- Cloud/remote version sync.
- Page-content search across version history.

## Data Model Layering

Four distinct concepts, deliberately kept separate:

1. **Canonical page data** — `pages` + `page_contents` (unchanged from Phase A/B).
   The single source of truth for "what a page currently contains." Version
   history never becomes the source of truth; restoring a version always writes
   back into these same tables.
2. **Historical snapshots** — `page_versions`. Immutable once inserted.
3. **Temporary recovery drafts** — `page_recovery_drafts`, one row per page,
   continually overwritten. See [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).
   A recovery draft is never itself a `page_versions` row and never appears in
   the version history list until the user explicitly restores it (at which
   point it is promoted to canonical content and *also* recorded as a
   `recovered` version).
4. **Runtime UI state** — selected version, open/closed panel, preview mode.
   Never persisted anywhere; lives in React component state
   (`useVersionHistory`, `VersionHistoryPanel`).

## Schema

See migration `0005_page_versions.ts` for the authoritative DDL and
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) for the full column reference. Summary:

```sql
CREATE TABLE page_versions (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content_json TEXT NOT NULL,
  content_schema_version INTEGER NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  source TEXT NOT NULL CHECK (source IN ('automatic', 'manual', 'before_restore', 'recovered')),
  label TEXT NULL CHECK (label IS NULL OR length(label) <= 120),
  created_at TEXT NOT NULL,
  created_by_action TEXT NULL
);
CREATE INDEX idx_page_versions_page_id_created_at ON page_versions(page_id, created_at);
CREATE INDEX idx_page_versions_page_id_source ON page_versions(page_id, source);
```

`content_json`/`content_schema_version` are stored verbatim — a version's
content is validated with the exact same `parseStoredContent` codec path a
live page's content is (see `src/lib/pageContentCodec.ts`), so a version
written by an older schema version is still readable and previewable, subject
to the same forward-compatibility rule as live content.

## Version Sources

Exactly four, enumerated in the `source` CHECK constraint:

| Source           | Written by                                            |
| ----------------- | ------------------------------------------------------ |
| `automatic`        | `save_page_content_versioned`, after a successful canonical save (subject to dedup/cooldown below) |
| `manual`            | The user's explicit "Save version" action               |
| `before_restore`   | An automatic safety snapshot of whatever was canonical immediately before a restore overwrote it |
| `recovered`        | Written when a recovery draft is promoted to canonical content |

## Hashing and Canonicalization

A single formula, implemented independently (and required to stay in sync) in
two places:

- TypeScript: `src/lib/versionHash.ts` — `computeVersionHash(title, contentJson, contentSchemaVersion)`
- Rust: `src-tauri/src/db.rs` — `compute_version_hash(title, content_json, content_schema_version)`

```
hash = SHA256(JSON.stringify({ title, contentJson, contentSchemaVersion }))
```

Both implementations produce the exact key order `title`, `contentJson`,
`contentSchemaVersion` with no whitespace — Rust builds this string manually
(`format!("{{\"title\":{},...")`) using `serde_json::to_string` per field for
identical JSON-string escaping to `JSON.stringify`, rather than relying on a
`HashMap`'s (unordered) serialization.

Deliberately **excluded** from the hash: runtime PDF URL, current PDF page,
zoom, search query, selection, UI panel state, transient editor IDs, and any
timestamp. Two saves that produce logically identical title+content always
hash identically regardless of when they happened — this is what makes
duplicate-suppression correct.

`content_json` must already be `serializeBlocks`'s canonical output (link/
attachment-URL sanitization applied) before it is hashed or stored — this is
guaranteed because the canonical save path (`savePageContentVersioned`) always
serializes through `serializeBlocks` first, and Rust never re-serializes
content it's given, only stores/hashes exactly what TS sent.

## Automatic Snapshot Policy

Implemented once, in `save_page_content_versioned` (`src-tauri/src/db.rs`) —
the single atomic entry point normal autosave goes through:

1. Update canonical `page_contents` (always happens, regardless of the
   decisions below).
2. Compute `content_hash` from the current title + the content just saved.
3. Look up the most recent `page_versions` row for this page (any source).
4. **Duplicate suppression**: if the hash (and title) match the latest
   version exactly, no new version is created — an autosave that produces
   byte-identical canonical content (e.g. an undo back to a previously-saved
   state) never creates a redundant snapshot.
5. **Cooldown**: if the latest version exists and is less than
   `AUTOMATIC_VERSION_COOLDOWN_SECONDS` (**5 minutes**, chosen so a normal
   editing burst — many saves within a few minutes — produces at most one
   snapshot, while a real multi-minute session still accumulates several
   checkpoints) old, no new automatic version is created — even if the
   content differs from that version. The canonical content is still saved;
   only the snapshot is skipped.
6. If neither condition suppresses it, insert a new `automatic` version and
   run retention pruning (below).

This applies uniformly regardless of *what* changed — typing, PDF/file
insertion, replace, caption edits — since it is keyed off the final saved
`page_contents` row, not any specific block type.

**Explicitly does not create a version on**: every keystroke, every render,
every PDF viewer-only interaction (page navigation, zoom, rotation, search —
none of these call `savePageContentVersioned` at all, since they never touch
canonical content), or a save that produces identical content.

## Manual Snapshot Policy

`create_manual_version` (`src-tauri/src/db.rs`), triggered by the "Save
version" action in `VersionHistoryPanel`:

- Always available, independent of the automatic cooldown.
- Label is optional, trimmed, capped at `MAX_VERSION_LABEL_LENGTH` = 120
  characters (enforced by both the CHECK constraint and the command).
- Skips inserting a duplicate only when content is unchanged from the
  immediately preceding version **and** no label was given — an
  identical-content snapshot with a meaningful label (e.g. "Before
  restructuring" applied right after an automatic snapshot already captured
  the same bytes) is still worth keeping as a named bookmark, so a label
  alone is sufficient reason to insert a new row.

## Version Immutability

`page_versions` rows are never updated after insertion. There is no "edit
version"/"replace version"/"rename version" operation anywhere in the
codebase. A manual version's `label` is set once, at creation, and is
immutable thereafter. Restoring a version always writes *new* canonical state
(and typically a new `before_restore` row) — it never mutates the row being
restored from, which is asserted directly in tests (e.g.
`restoring_a_version_applies_its_content_and_creates_a_before_restore_snapshot`
in `src-tauri/src/db.rs` and the equivalent Vitest/Playwright coverage).

## Version Retention

- Automatic versions: the newest 100 per page are kept
  (`MAX_AUTOMATIC_VERSIONS_PER_PAGE`); older automatic versions are pruned
  transactionally immediately after each new automatic insert.
- Manual, `before_restore`, and `recovered` versions are **never** pruned by
  this mechanism.
- Pruning never removes the version currently being previewed mid-transaction
  (pruning only ever runs as part of a `save_page_content_versioned`
  transaction, never concurrently with a read), never touches canonical page
  content, and never touches attachments.

100 was chosen as a bound generous enough that a very actively edited page
still retains a useful multi-day/week history (at the 5-minute cooldown, 100
snapshots is at least ~8 hours of continuous distinct edits) without allowing
unbounded per-page growth.

## Atomic Save Architecture

`save_page_content_versioned` writes `page_contents` + (conditionally)
`page_versions` + (conditionally, one row) `page_recovery_drafts` deletion —
genuinely multi-table, so it goes through the same dedicated
`rusqlite::Transaction` boundary in `src-tauri/src/db.rs` that Phase A
established for page creation/restore, for the identical reason: see
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md) for why a
hand-rolled multi-statement transaction over `@tauri-apps/plugin-sql`'s
connection pool cannot give this guarantee.

`src/db/versionRecoveryOperations.ts` mirrors `atomicPageOperations.ts`'s
shape exactly: a `VersionRecoveryOperations` interface, a
`createTauriVersionRecoveryOperations()` production implementation (invokes
the Rust commands), and a `createSqlDriverVersionRecoveryOperations(driver)`
fallback that reproduces the identical dedup/cooldown/retention/restore logic
directly over a `SqlDriver` — used by every Vitest test and as
`createVersionRepository`'s default argument, so tests exercise real
transactional SQL behavior (via `NodeSqliteDriver`, a single unshared
connection) without needing a running Tauri process.

`usePageContentAutosave` (`src/hooks/usePageContentAutosave.ts`) was changed
in this phase to call `versionRepository.savePageContentVersioned` instead of
`pageRepository.savePageContent` — the debounce/dedup/concurrency machinery in
`createAutosaveController` (`src/lib/autosaveController.ts`) is completely
unchanged; only the underlying save call moved. This means the existing
concurrency guarantee (at most one save in flight, retried against the latest
value if a newer edit arrives mid-save) still holds, and by extension:
version creation only ever happens for an actually-distinct, settled
debounce, never concurrently, never for stale content.

## Editor Session Handling

`src/lib/editorSession.ts` generates one random UUID per application/renderer
session (`getEditorSessionId()`, cached module-level). Not a user identity,
never persisted as page content — its only purpose is letting
`save_page_content_versioned` clear *this session's* recovery draft on
successful save without touching a draft belonging to a different (older)
session for the same page, which matters if two windows/tabs were ever open
on the same page (see
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#recovery-draft-write-policy)).

## History Repository/Service

- `src/repositories/versionRepository.ts` — `listVersions(pageId)` (a plain
  `SELECT ... ORDER BY created_at DESC, id DESC`, no atomic-ops boundary
  needed for a read), plus the three atomic-ops-backed writes.
- `src/hooks/useVersionHistory.ts` — owns the panel's list/manual-save/restore
  UI state; only fetches the list while the panel is actually open (an
  unopened/never-opened `VersionHistoryPanel` never calls
  `listVersions`, so mounting the (always-present, conditionally-disabled)
  header button never triggers a repository call).

## History UI

Entry point: an IconButton labeled "Version history" in
`PageHeaderActions` (`src/components/pageHeader/PageHeaderActions.tsx`),
next to the existing favorite/trash controls — matching the project's
existing "page management stays in the header" convention (see that file's
own doc comment). Disabled until the page's content has loaded once (so a
diff summary always has real "current" content to compare against).

`VersionHistoryPanel` (`src/components/versionHistory/VersionHistoryPanel.tsx`)
is a `SidePanel` (`src/components/ui/SidePanel.tsx` — a new, reusable,
larger sibling of the existing `ConfirmationDialog`, same hand-built
focus-trap/Escape/backdrop-click/focus-return contract, `role="dialog"`
rather than `"alertdialog"`) containing:

- A "Save a version of the current content" mini-form (optional label input +
  "Save version" button) — always visible, independent of the list state.
- The version list: newest first, timestamp, a source badge, and label when
  present. Empty state: "No previous versions yet."
- Clicking a version toggles its **read-only preview** in place (see below).
- A **restore** button inside the preview, gated by a destructive
  `ConfirmationDialog` ("The current content will be replaced. A safety
  snapshot of what's there now will be saved first, so this can be undone.").

## Preview Architecture

**Deliberately not a full non-editable BlockNote editor instance** in this
phase. Building one that safely renders every custom block type (image/PDF/
generic-file) without resolving live attachment URLs, without executing PDF
viewer actions, and without accidentally becoming editable is a meaningfully
larger task than this phase's time budget allowed for safely — see "Known
Limitations" below. Instead, `VersionHistoryPanel`/`RecoveryBanner` render a
small, purpose-built plain-text extraction of the version/draft's blocks
(title + recursive inline-text walk, matching the shape of
`extractPlainText` in `pageContentCodec.ts` but kept local since it's a
display-only concern, not a storage concern).

This trivially satisfies every safety requirement for preview (no resolved
URLs, no PDF actions, no external file opens, no editable surface — asserted
directly by Playwright/Vitest tests checking
`document.querySelector("[contenteditable]")` is absent during preview) at
the cost of not showing rich block rendering (images, PDF cards, formatting)
in the preview — the preview is a readable but plain rendering of the
content, not a pixel-accurate one.

Preview interactions are guaranteed inert:

- Selecting a version never calls `notifyChange`/`upsertDraft` — the preview
  reads `version.contentJson` directly via `parseStoredContent`, never
  mounts `BlockNoteEditor`, so there is no autosave controller and no
  recovery-draft controller to accidentally trigger.
- Closing the preview or the whole panel never mutates anything server-side.
- A version whose stored content fails to parse (`parseStoredContent`
  throws) renders a safe fallback message rather than crashing the panel.

## Version Comparison

`src/lib/versionDiff.ts` — `computeVersionDiffSummary(currentTitle,
currentBlocks, otherTitle, otherBlocks)`, returning:

- `titleChanged: boolean`
- `wordCountDelta: number` (word count of `extractPlainText`, current minus other)
- `blockCountDelta: number` (recursive block count, including nested children)
- `attachmentCountDelta: number` (recursive count of `image`/`pdf`/`genericFile` blocks)

Deliberately **not** a character-level diff — BlockNote's rich block/inline
JSON structure makes a naive text diff either misleading (diffing serialized
JSON) or a substantial standalone project (structural block-tree diffing) to
get right; the four-number summary above was judged the correct scope for
this phase. Never exposes attachment UUIDs, hashes, internal paths, or raw
JSON in the UI.

## Restore Flow

`restore_page_version(page_id, version_id)` (`src-tauri/src/db.rs`), one
transaction:

1. Look up the target version (`page_id` + `version_id` — a version from a
   different page can never be restored onto this one).
2. Read current canonical state.
3. Insert a `before_restore` snapshot of the *current* state (`created_by_action:
   "restore_page_version"`).
4. `UPDATE pages SET title = <target.title>` and `UPDATE page_contents SET
   content_json = <target.content_json>, schema_version = <target.content_schema_version>`.
5. Delete any recovery draft for the page (it now refers to a stale base).
6. Commit.

If any step fails, the whole transaction rolls back — current title/content
are provably untouched (`restoring_an_unknown_version_id_fails_and_leaves_
canonical_content_untouched` in both the Rust and Vitest suites asserts this
directly: canonical content after a failed restore attempt is byte-identical
to before it).

After a successful restore, the frontend (`PageView.tsx`'s
`handleContentRestored`) does **not** attempt to live-patch the mounted
editor. It bumps `contentRefreshToken` (a local counter included in
`PageBody`'s React `key`), forcing a full remount: a fresh `usePageContent`
fetch, a brand-new `BlockNoteEditor` instance, and a brand-new autosave
controller seeded with the restored content as its baseline. This is the
same "never live-patch, always remount" principle
[EDITOR_ARCHITECTURE.md](EDITOR_ARCHITECTURE.md) already uses for page-to-page
navigation, applied to the "content changed underneath the open page" case —
it structurally rules out a stale in-flight autosave overwriting the
just-restored content, since the old controller (and its closure over the old
`pageId`+content baseline) is torn down, not reused. `bumpCurrentPageVersion()`
and `bumpTreeVersion()` (`src/state/dataVersionStore.ts`) are also called, so
the page title shown in the header/sidebar refreshes too if it changed.

## Undo Restore (before_restore Safety)

A restore is reversible by selecting the automatically-created
`before_restore` version (labeled "Before restore" in the UI via
`SOURCE_LABELS`) and restoring *that* — no separate undo engine exists or is
needed. Restoring the `before_restore` version itself creates *another*
`before_restore` snapshot (of the state being restored away from), so the
chain is always reversible, never a dead end.

## Codec and Validation

`page_versions.content_json`/`content_schema_version` are validated on read
through the exact same `parseStoredContent` path live content uses — a
version written by an older/future build is handled with the same
`InvalidContentError`/`UnsupportedSchemaVersionError` safe-fallback behavior,
never a crash. `page_versions.label` is validated both at the database layer
(`CHECK (length(label) <= 120)`) and in the writing command (Rust rejects
via `version_invalid`; the SQL-driver fallback throws `DatabaseError`).

## Plain-Text Extraction

Not applicable to `page_versions` directly — a version's `content_json` is
the same block-array shape live `page_contents.content_json` is, so it goes
through the exact same `extractPlainText`/preview-local text extraction as
live content, including the existing PDF/generic-file/image line formats
documented in [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Plain-Text
Extraction". No UUID, hash, path, or runtime URL is ever included.

## Performance Safeguards

- `listVersions` only fires while the panel is actually open (see "History
  Repository/Service" above) — never on every page load.
- No version content is parsed until the user actually clicks to preview it
  (`tryParseBlocks` runs only for the currently-selected version, not the
  whole list).
- Retention pruning runs once per automatic-version insert, not as a
  separate scheduled/background job.
- The diff summary recomputes only when the selected version changes (it's
  a `const` derived directly in the render body from `selected`/
  `selectedBlocks`, not a separate effect/state).

## Accessibility

- `VersionHistoryPanel` is `role="dialog"` with `aria-labelledby` pointing at
  a visible heading; `SidePanel` traps Tab/Shift+Tab, closes on Escape,
  returns focus to the triggering control on close (identical contract to
  the existing `ConfirmationDialog`).
- Each version row is a real `<button>` (native keyboard reachability, no
  custom key handling needed) with `aria-current` reflecting selection.
- The "Previewing an older version" state text has `aria-live="polite"`.
- Restore requires a second, explicit confirmation via the existing
  `ConfirmationDialog` component (native focus trap, `role="alertdialog"`).
- Manual-save and restore errors render with `role="alert"`.

## Migration Tests

`src/db/__tests__/migration0005.test.ts` (13 tests) — fresh-database
application, upgrade-from-0004 preserving existing pages/content, valid/
invalid row acceptance for all three new tables (`page_versions`,
`page_recovery_drafts`, `backup_records` — the latter two documented in
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)), CHECK constraint
rejection (invalid `source`, over-length `label`, malformed `content_hash`,
invalid `status`/`trigger`, negative size), required indexes, idempotent
re-run, and post-migration `PRAGMA integrity_check`/`foreign_key_check`.

## Rust Tests

`src-tauri/src/db.rs`'s `tests` module (additions in this phase): automatic
version creation, duplicate-content suppression, cooldown suppression (with
the created-at timestamp backdated directly in the test DB rather than
sleeping 5 real minutes), distinct content after cooldown elapses creating a
version, trashed-page save rejection, matching-vs-non-matching editor-session
recovery-draft cleanup, retention pruning (manual preserved, automatic capped
at 100), version restore (content applied, `before_restore` created, restored
row itself untouched), restore of an unknown version id (fails cleanly, no
partial state), recovery-draft restore (promotion + `recovered` version +
draft deletion), restore of a missing draft (fails cleanly), and an 8-thread
concurrent-saves test asserting `PRAGMA integrity_check`/`foreign_key_check`
still pass afterward (mirroring the existing page-creation concurrency test).

## Vitest Tests

- `src/lib/__tests__/versionHash.test.ts` — determinism, 64-hex-char output,
  sensitivity to title/content/schema-version changes.
- `src/lib/__tests__/versionDiff.test.ts` — title-changed detection, word/
  block/attachment count deltas (including nested blocks), zero-delta for
  identical content.
- `src/repositories/__tests__/versionRepository.test.ts` (11 tests, against a
  real temp SQLite database via `createTestRepository`) — automatic version
  creation, duplicate suppression, `PageNotFoundError`/`PageTrashedError`,
  manual version + label trimming, manual version during cooldown, restore
  applying content + creating `before_restore`, `VersionNotFoundError`
  leaving content untouched, retention/manual-preservation, cooldown
  suppression with a differing edit.
- `src/components/versionHistory/__tests__/VersionHistoryPanel.test.tsx`
  (6 tests, injected stub repository) — empty state, list rendering, manual
  save, read-only preview (asserting no `[contenteditable]` is created),
  guarded restore success, restore failure surfacing an error without
  calling `onRestored`.

## Playwright Tests

`e2e/versionHistoryAndBackups.spec.ts`'s `version history` describe block (6
tests, real WebKit, in-memory fixture repository — see
`e2e/fixtures/inMemoryVersionRepository.ts`): panel opens to an empty state,
Escape closes it, manual save with a label lists it, preview is read-only and
shows a difference summary, restore (after confirmation) applies the older
content and clears the newer edit, and a `before_restore` entry exists and is
itself restorable after a restore.

**Automatic-snapshot cooldown timing is intentionally not exercised in
Playwright** — the in-memory fixture repository has no cooldown at all (every
distinct save creates an automatic version immediately), specifically so
these tests don't need real 5-minute waits or a fake-clock harness around a
real browser process. Cooldown/dedup timing itself is covered by the Rust and
Vitest suites above, which can control time/database timestamps directly.

## Known Limitations

- **Preview is plain-text, not a rich block-tree renderer.** See "Preview
  Architecture" above for the full rationale — a safe, correct plain-text
  preview was chosen over a partially-safe rich preview.
- **`plain_text` (the `page_contents` column, currently unused by any shipped
  feature — reserved for a future full-text-search phase) is not
  recomputed on restore.** Recomputing it requires the same BlockNote
  block-tree walk `extractPlainText` performs, which is TypeScript-only;
  Rust's restore transaction copies `content_json` verbatim but leaves
  `plain_text` stale until the next real content edit refreshes it. Since no
  shipped feature reads this column, this has no user-visible effect today.
- **Diff summary is a practical approximation**, not a precise diff — see
  "Version Comparison" above.
- A page's title can only change via `renamePage` or a restore; version
  history does not track intermediate title-only edits as their own
  automatic snapshots (a title change alone does not call
  `savePageContentVersioned`). A subsequent content edit's automatic
  snapshot will capture whatever title was current at that time.

## Explicit Phase D+ Deferral

Not implemented, and none planned for this phase: full-text search across
version history, exporting a specific version, comparing two arbitrary
historical versions against each other (only current-vs-selected is
supported), a rich/interactive preview renderer, per-version attachment
garbage collection.
