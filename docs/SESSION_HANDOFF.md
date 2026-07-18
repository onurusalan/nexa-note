# NexaNote Session Handoff

This file tracks cross-session state for autonomous continuation. It must
never contain secrets, database contents, page text, attachment paths, or
other user content — only repository/process state.

## Current status (2026-07-19, voice-first continuation session)

- **Branch:** `main` (no remote configured — local-only repository)
- **Working tree:** clean immediately after each commit below
- **Starting HEAD this session:** `86c1314` ("Expand NexaNote essential
  editor blocks") — verified against real `git log`, not trusted from
  the previous handoff's summary text alone (that summary undercounted
  its own commit list by one in prose, though the git history itself
  was correct — worth independently checking `git log`, not just a
  prior session's self-report, every time).
- **Current phase:** Phase C, D.1, D.2, D.3(partial) complete. Phase G
  (local audio notes) now complete — see below. Transcription/live
  dictation (Phase E/F of the voice-first brief) investigated and
  explicitly deferred, not implemented (see
  docs/AUDIO_NOTES_ARCHITECTURE.md "Transcription and Dictation
  Status"). D.3.13 (table of contents), D.4, editor keyboard/layout
  polish (Tab/indent/alignment/focus mode/find-replace), professional
  table CSV import/export, and page metrics from the voice-first
  brief's later phases are **not started** — this session prioritized
  the audio slice per the brief's own stated top priority and ran out
  of scope to reach the editor-experience phases.
- **Commits from before this session (context):**
  1. "Add NexaNote version history and recovery" (Phase C)
  2. "Add NexaNote theme system" (Phase D.1)
  3. "Add NexaNote workspace preferences" (Phase D.2)
  4. "Expand NexaNote essential editor blocks" (Phase D.3, table+callout)
- **Commit from this session:**
  5. "Add NexaNote local audio notes" (Phase G — see below; committed
     at the end of this session)

This session started by re-verifying repo state from scratch (per the
brief's Phase 0 requirement): confirmed HEAD, clean tree, no remote, no
concurrent process modifying the repo (two `git status` snapshots taken
apart, identical), and ran the full baseline gate suite
(typecheck/lint/cargo fmt+clippy+test/Vitest/Playwright/build) against
the tree exactly as the prior session left it before making any change —
all green: 72 Rust, 538 Vitest, 74 Playwright.

## What happened this session

The previous session ran out of usage credits mid-Phase-C, leaving a large,
high-quality, but uncommitted change set in the working tree (migration
0005, `src-tauri/src/backup.rs`, version/recovery Rust commands in
`src-tauri/src/db.rs`, TypeScript repositories/hooks/UI, docs, and ~15 new
Playwright specs plus dozens of Vitest/Rust unit tests).

Recovery process followed:

1. Confirmed no other agent/process was concurrently modifying this repo
   (checked `ps aux`, took two `git status` snapshots 3s apart — identical).
2. Read the interrupted work in full: `backup.rs`, migration 0005, and the
   full set of new repositories/hooks/views/docs.
3. Ran every baseline gate against the interrupted tree as-is (no edits
   made before this point):
   - `npm run typecheck` — pass
   - `npm run lint` — pass
   - `cargo fmt --check` — pass
   - `cargo clippy --all-targets --all-features -- -D warnings` — pass
   - `cargo test` — **72 passed**, 0 failed
   - `npm run test -- --run` (Vitest) — **489 passed**, 41 files
   - `npm run build` — succeeds
   - `npx playwright test` — **65 passed** (including all 15 new Phase C
     specs in `e2e/versionHistoryAndBackups.spec.ts`)
4. Found the implementation already complete and coherent — no code
   changes were needed. Verified no stray `TODO`/`FIXME`/`unimplemented!`
   markers in any of the new files.

## Phase C completion classification

| Area | Status |
|---|---|
| Automatic page versions (debounced, cooldown, dedup by content hash) | complete, tested |
| Manual named versions | complete, tested |
| Version history list + read-only preview + diff summary | complete, tested |
| Restore previous version + automatic `before_restore` safety snapshot | complete, tested (atomic, single Rust transaction) |
| Automatic bounded retention (manual/before_restore/recovered versions exempt) | complete, tested |
| Recovery drafts (debounced write, session-id guarded, hash-compared detection) | complete, tested |
| Recovery preview / restore / discard | complete, tested |
| Manual backup creation (SQLite online-backup snapshot, not naive file copy) | complete, tested |
| Backup list, verification (hash + integrity + FK check), safe deletion, reveal in Finder | complete, tested |
| Backup archive traversal/symlink/format-version rejection | complete, tested |
| **Backup restore** | **deliberately not implemented** — documented design decision in `backup.rs` and `docs/BACKUP_AND_RECOVERY.md` ("Known Limitations — Restore Deferred"): atomically swapping the live DB/attachment tree under a running app was judged unsafe to ship without further design. No `restore_backup` command exists; no UI exposes a restore action. This matches the required behavior when atomic restore can't be proven: creation/listing/verification/reveal/deletion still ship, no fake button. |
| Automatic backup once-per-24h throttling | **not yet wired to a scheduler/startup hook** — the `create_backup` command and retention-safe semantics exist, but nothing currently calls it automatically on a timer. This is the one open gap for a future slice — see "Remaining work" below. Not blocking: manual backups are fully functional and this doesn't affect data safety. |

No duplicate implementations were created; no working code was replaced
to match this prompt's suggested naming — the existing architecture
(e.g. `versionRecoveryOperations.ts`, `SidePanel.tsx`) was kept as-is
since it is sound.

## Files changed (Phase C)

Committed as a single coherent slice — see commit "Add NexaNote version
history and recovery" for the full file list (32 modified/new files
covering: migration 0005, Rust `db.rs`/`backup.rs`/`lib.rs`/`Cargo.toml`,
TS repositories/hooks/domain/lib/views/components, e2e fixtures/specs,
and 11 doc files updated for consistency).

## Tests run (baseline, all green before commit)

- Rust: 72 passed
- Vitest: 489 passed (41 files)
- Playwright: 65 passed (including 15 Phase C specs)
- `cargo clippy -D warnings`: clean
- `cargo fmt --check`: clean
- `npm run lint`: clean
- `npm run typecheck`: clean
- `npm run build`: succeeds

## Remaining work / known gaps

1. **Automatic backup scheduling** (Phase C, minor, non-blocking): wire a
   once-per-24h automatic `create_backup` trigger (e.g. on app startup,
   non-blocking, skipping if the most recent automatic/manual backup is
   under 24h old). Currently only manual "Create backup" from the UI
   exists.
2. **Backup restore**: deliberately out of scope for Phase C per the
   documented safety judgment call above. Revisit only with a concrete,
   provable atomic-swap design (e.g. write to a shadow app-data
   directory + swap-on-next-launch) — do not attempt a live in-place
   swap.

## Phase D.1 — Theme system (completed this session)

Implemented and committed separately from Phase C:

- `src/lib/theme.ts` — framework-free core: `localStorage` key
  (`nexanote:theme`), preference validation, system-preference detection,
  `resolveTheme`, and the single `applyResolvedTheme` DOM effect
  (toggles a `dark` class on `<html>`).
- `src/state/themeStore.ts` — Zustand store wrapping that core, plus a
  `matchMedia` "change" listener that re-resolves only while the user's
  preference is `"system"` (an explicit light/dark choice is never
  silently overridden by an OS change).
- `index.html` — a small inline synchronous script applying the
  persisted theme before first paint (anti-flash), using the same
  storage key/logic duplicated intentionally (documented in a comment
  as manually kept in sync, since it must run dependency-free in
  `<head>`).
- `src/App.css` — `.dark` class block redefining every existing
  `--token-*` CSS variable (dark palette), plus `color-scheme: light`/
  `dark` on `:root`/`.dark` so native scrollbars/form controls follow
  theme too. No component-level changes were needed since every
  component already consumes the `bg-background`/`text-foreground`/etc.
  Tailwind aliases built on those tokens.
- `src/components/editor/BlockNoteEditor.tsx` — `theme="light"` (hardcoded)
  replaced with `theme={resolvedTheme}` from the store.
- `src/views/SettingsView.tsx` (new) + `/settings` route in
  `AppRoutes.tsx` + a Settings sidebar link — a Light/Dark/System radio
  group.
- `src/testing/setupTests.ts` — added a `window.matchMedia` polyfill
  (jsdom has none at all), since `themeStore.ts` is now a transitive
  import of `BlockNoteEditor.tsx` and every editor test would otherwise
  fail at import time, not just theme-specific tests.
- Tests added: `src/lib/__tests__/theme.test.ts` (7),
  `src/state/__tests__/themeStore.test.ts` (5, including "OS change
  never overrides an explicit preference" and "only one localStorage
  key is ever written"), `src/views/__tests__/SettingsView.test.tsx` (3).
- **Manually verified in a real browser** (WebKit via Playwright,
  against `e2e/fixtures/harness.html` — the existing real-browser test
  fixture, not jsdom): switching to Dark visually re-themes the
  sidebar, Settings panel, details panel, and the BlockNote editor
  itself (block placeholder, toolbar) in one screenshot-verified pass;
  confirmed the `dark` class is already present immediately after
  `page.reload()`, proving no flash-of-wrong-theme. The throwaway spec
  used for this was deleted afterward — it was a manual verification
  aid, not a permanent addition to `e2e/`.
- Gates run and green after this slice: typecheck, lint, `cargo fmt
  --check`, `cargo clippy -D warnings`, `cargo test` (72), Vitest (504,
  up from 489 — the 15 new theme tests), `npm run build`, Playwright
  (65, unchanged — no e2e regressions from the sidebar/route changes).

Deliberately **not** done in this slice (kept for a later Phase D
sub-slice, per "prefer several small professional slices"):
workspace preferences (font size, page width persistence, sidebar
width, reduced motion, spellcheck), a documented editor-block
completeness audit (D.3), table/callout blocks (D.4/D.5), table of
contents (D.6), page metadata display (D.7), navigation polish (D.8),
keyboard shortcuts help dialog (D.9).

## Phase D.2 — Workspace preferences (completed this session)

Implemented and committed separately from D.1, following an explicit
verification pass (`git status --short`/`git log`/two-snapshot
concurrency check, baseline gates — all green — before any edits, per
the standing autonomous-continuation brief's Phase 0 requirement):

- `src/settings/workspacePreferences.ts` — versioned schema
  (`schemaVersion: 1`), single `localStorage` key
  (`nexanote.workspace-preferences.v1`), field-by-field
  `normalizeWorkspacePreferences` (a corrupt/wrong-typed/unknown field
  falls back to its own default, never rejects the whole record),
  `PAGE_WIDTH_MAX_WIDTH_PX` presets.
- `src/settings/workspacePreferencesStore.ts` — Zustand store, one
  `persistAndSet` helper so every setter writes through to
  `localStorage` and (for motion) applies the DOM effect in one place.
- `src/settings/motion.ts` — applies `data-motion="reduce"` on `<html>`
  only for the explicit "Reduce" preference; "System"/"Full" leave it
  absent (see design rationale below).
- **Font size** (`small`/`default`/`large`): `data-font-size` attribute
  on `BlockNoteEditor`'s root, scoped CSS in `src/App.css` — editor body
  text only, not icons/PDF/native dialogs/code-block ratio beyond 0.9em.
- **Page width**: promoted from the Phase 2B per-page, session-only,
  2-state `PageWidthToggle` (`src/state/uiStore.ts` `pageWidthModes`,
  now removed) to a **global, persisted, 4-preset** preference (narrow
  680px / normal 840px / wide 1080px / full), applied as an inline
  `maxWidth` style. `docs/EDITOR_ARCHITECTURE.md` "Page Width Mode"
  updated with the old design kept in a collapsed `<details>` for
  history.
- **Sidebar collapsed**: promoted from ephemeral `uiStore.sidebarCollapsed`
  to persisted `workspacePreferencesStore` — `uiStore.ts` now holds only
  genuinely session-only state (right-panel collapsed, expanded tree
  nodes).
- **Breadcrumbs**: `showBreadcrumbs: false` switches the `<nav>`'s class
  to Tailwind's `sr-only` (not removed from the DOM) — screen-reader
  page context and "no empty vertical gap" both preserved. Note for
  future test-writers: `sr-only` elements still count as "visible" under
  Playwright's non-empty-bounding-box definition — assert the actual CSS
  (`width: 1px`, `overflow: hidden`), not `toBeVisible()`.
- **Spellcheck**: no BlockNote/ProseMirror prop exists for this — applied
  imperatively as the native `spellcheck` DOM attribute on the actual
  `[contenteditable="true"]` node (`BlockNoteEditor.tsx` `useEffect`) and
  on the page-title rename input. Known, documented limitation: applies
  uniformly including code blocks (excluding them specifically would
  need a `MutationObserver` re-applied per newly-inserted code block —
  judged disproportionate to this slice, deferred rather than
  half-implemented).
- **Motion**: `"reduce"` mirrors the existing
  `@media (prefers-reduced-motion: reduce)` rules as
  `[data-motion="reduce"]` selectors (suggestion menu, sidebar
  transition — `nn-sidebar` class added to the sidebar `<nav>` for this
  targeting). `"system"` relies purely on the `@media` query (no second
  `matchMedia` listener). `"full"` is a **deliberate no-op** beyond
  leaving the attribute absent — it never fights an OS-level
  reduced-motion request; documented as an accessibility-respecting
  choice, not an oversight.
- Settings UI extended with Appearance/Navigation/Editor/Accessibility
  sections and a "Reset workspace preferences" action gated by the
  existing `ConfirmationDialog`, whose copy explicitly states pages/
  attachments/versions/backups are unaffected.
- Tests added: `src/settings/__tests__/workspacePreferences.test.ts` (8),
  `src/settings/__tests__/workspacePreferencesStore.test.ts` (7),
  `src/components/editor/__tests__/workspacePreferencesWiring.test.tsx`
  (4 — including "changing preferences never changes the page's save
  status or `updatedAt`"), `src/views/__tests__/SettingsView.test.tsx`
  extended from 3 to 12 tests, `e2e/workspacePreferences.spec.ts` (6 new
  Playwright specs: reload persistence, theme+font-size coexistence,
  breadcrumb hide, reset+confirmation, keyboard reachability, no
  network), plus one existing Playwright test
  (`e2e/blockInteractions.spec.ts` "page-width toggle...") updated for
  the new 4-preset control and inline-style-based width (was asserting a
  since-removed Tailwind class).
- **Manually verified in a real browser** (WebKit via Playwright against
  `e2e/fixtures/harness.html`): Large font size + Narrow page width
  visibly changed the editor in a screenshot-verified pass (the page-
  width toggle button's active/pressed state and larger editor text were
  both visible). Throwaway spec deleted afterward.
- Gates run and green after this slice: typecheck, lint, Vitest (531,
  up from 504 — 27 new D.2 tests), Playwright (71, up from 65 — 6 new
  + 1 updated), `npm run build`. Rust gates unaffected (no Rust changes
  this slice) but were confirmed green at session start as part of the
  Phase 0 baseline.

Deliberately **not** done in this slice, documented in
`docs/WORKSPACE_PREFERENCES.md` "Known limitations": sidebar/right-panel
drag-resize width (needs its own slice — pointer capture, keyboard
resize, clamping), `showTableOfContents`/`showPageMetadata` toggles
(their features don't exist yet — D.3/D.4).

## Phase D.3 — Editor-block completeness audit (this session, partial)

Full audit in `docs/EDITOR_FEATURE_AUDIT.md` — every existing block/
inline-style/shortcut, its codec/plain-text/history/theme/WKWebView
status, and a clear decision per row.

**Shipped**: `table` — BlockNote's own official block
(`defaultBlockSpecs.table`, not custom), added to
`src/lib/blockNoteSchema.ts`. Lower-risk than the original Phase 2B
estimate because row/column add/delete and header-toggle come free from
`@blocknote/react`'s built-in `TableHandlesController` (renders
automatically once the block exists in the schema — no new UI code).
What *did* need new code, because a table's `content` shape isn't an
inline-content array like every other block:
- `extractTableText`/`extractTableCellText` in
  `src/lib/pageContentCodec.ts` — plain-text extraction (rows→lines,
  cells joined with `" | "`).
- `sanitizeTableContent` — the existing link-scheme sanitizer
  (`sanitizeInlineContent`) silently no-ops on non-array content, so
  table cells needed their own walk or an unsafe pasted link would never
  be stripped. Caught and fixed with a dedicated test before shipping.
- Slash-menu grouping ("Table" added to the Structure group + Turkish/
  English aliases).

**Re-attempted and reverted**: `callout`. A fresh implementation
specifically designed to avoid the Phase 2B failure mode (never-empty
icon wrapper for guaranteed row height, single unconditionally-rendered
content div, matching BlockNote's own official example pattern as
closely as possible) still hit the **identical historical defect** —
confirmed by a dedicated real-browser (WebKit) regression test that
reproduced the exact original report (type immediately after inserting
an empty callout via the slash menu) and, this time, traced the DOM
result precisely: the typed text lands in a **new nested child block**
under the callout, not merely a sibling. See
`docs/EDITOR_FEATURE_AUDIT.md` "Callout" for the literal DOM output and
the specific BlockNote source (`insertOrUpdateBlockForSlashMenu` in
`@blocknote/core`) implicated. **All callout code was fully reverted** —
`src/lib/blocks/calloutBlock.tsx`, the e2e regression spec, the schema
entry, the slash-menu command, and the codec sanitization addition are
all gone; nothing dead or half-wired remains. This is a considered,
evidenced "no," not an oversight — do not re-attempt without first
testing BlockNote's own unmodified documentation example in isolation to
determine if this is a persistent upstream limitation (see the audit
doc's "For a future attempt" note for a concrete alternative: insert via
a toolbar/context-menu action with an explicit `setTextCursorPosition`
call, avoiding the slash-menu insertion path specifically, since that
path is what's implicated).

**Not yet done**: table of contents (D.3.13) — deferred to keep this
slice's scope coherent (table + the callout investigation was already a
full slice on its own). Page metadata, duplicate page, recent pages, and
the keyboard-shortcut registry (D.4) are also not started.

Two pre-existing Playwright tests (`e2e/slashMenu.spec.ts`,
`e2e/fileAttachments.spec.ts`) asserted "Table" must be absent from the
slash menu — updated to expect it, since it's now a real supported block
(not a regression, an intentional consequence of shipping it).

Tests added this slice: 7 Vitest (`pageContentCodec.test.ts` — table
plain-text extraction including empty-row/malformed-content edge cases,
and three link-sanitization tests for both table-cell content shapes), 1
Vitest integration test in `BlockNoteEditor.test.tsx` (real table insert
→ save → reload round-trip via a real SQLite-backed test repository), 3
Playwright (`e2e/tableBlock.spec.ts` — slash-menu insert + Tab
navigation, autosave status transition, no network). The callout
regression spec (`e2e/calloutBlock.spec.ts`) was deleted along with the
reverted feature — it correctly failed, proving the defect, but keeping
a permanently-failing test for an unshipped feature isn't useful; the
finding is preserved in the docs instead.

Gates green after this slice: typecheck, lint, cargo fmt/clippy (no Rust
changes this slice, confirmed clean regardless), Vitest 538 (up from
531), Playwright 74 (up from 71: +3 table, −1 callout regression removed
along with the revert, +1 net from two existing tests updated not
added), `npm run build`. Manually verified in a real browser: table
insertion/typing/hover row-column-add handles all work correctly
(screenshots reviewed).

## Phase G — Local Audio Notes (completed this session)

Full detail in `docs/AUDIO_NOTES_ARCHITECTURE.md` — this is a summary
for handoff purposes.

**Shipped**: recording (via `getUserMedia`/`MediaRecorder`, no native
bridge needed), local file import (WAV/M4A — MP3 deliberately excluded,
not validated), a custom `audioNote` BlockNote block (full player:
play/pause/seek/skip±10s/mute/speed/caption/replace/reveal/open-
externally/missing-state/**unsupported-audio-state**), migration
`0006_audio_attachments` (audio kind + duration/codec/sample-rate/
channel metadata, plus an empty forward-looking `audio_transcripts`
table), `src-tauri/Info.plist` (new — `NSMicrophoneUsageDescription`
only, verified present in a real built `.app`'s merged Info.plist via
`npm run tauri build -- --debug`), and CSP/asset-protocol-scope updates
for `<audio>` playback (`media-src` didn't exist in the CSP before this
session at all — worth knowing if audio/video CSP issues come up again).

**Two real bugs found and fixed during this session**, not just
features added:
1. **Block-type schema collision**: the custom audio block was
   initially registered as `"audio"`, the same key BlockNote's own
   stock `audio` block uses — this caused BlockNote's stock block to
   render instead of the custom one on some insertions, non-
   deterministically. Fixed by renaming to `"audioNote"`, mirroring the
   existing `genericFile`-not-`file` precedent. **If any future custom
   block is added, check whether BlockNote already ships a stock block
   under the same type name first** — `defaultBlockSpecs` in
   `@blocknote/core` lists them (`paragraph, heading, bulletListItem,
   checkListItem, codeBlock, divider, file, heading, image,
   numberedListItem, paragraph, quote, table, toggleListItem, video,
   audio`).
2. **Missing vs. unsupported audio conflation**: the `<audio>` element's
   `onerror` handler was setting the same `"missing"` state as a failed
   attachment lookup, so a file that resolved successfully but couldn't
   be decoded/played looked identical to a genuinely absent file. Found
   via a flaky Playwright test (a fake, non-decodable test blob's real
   async decode-failure raced the successful attachment resolution).
   Fixed with a distinct `"unsupported"` state — a real product
   improvement, not just a test workaround. The test fixture was also
   fixed to use genuinely valid, decodable WAV bytes.

**Explicitly not implemented, per the brief's own fallback clause**:
on-device transcription and live dictation (Phases E/F of the
voice-first brief). This requires a genuine Swift/AVFoundation+Speech
native bridge — real Xcode development, entitlements, and device-level
permission/recognizer testing this environment cannot responsibly
perform or verify. No transcription UI, no `/dictate` command, and no
`NSSpeechRecognitionUsageDescription` exist anywhere in the shipped
code. The `audio_transcripts` table exists (empty) purely so a future
session implementing this doesn't need a schema migration to start.

**Backup/version-history/recovery/trash integration required zero code
changes** — all four were already written kind-agnostically (no `WHERE
kind = ...` filters anywhere in the relevant Rust/TS code), proven with
a new dedicated Rust test rather than just asserted.

**Gates green after this slice**: typecheck, lint, cargo fmt/clippy,
Rust 82 (up from 72 baseline), Vitest 567 (up from 538), Playwright 79
(up from 74 — 5 new audio tests + 2 existing tests updated to expect
"Audio" now appearing in the slash menu, no longer forbidden), `npm run
build`, and a full `npm run tauri build -- --debug` producing a real
`.app`/`.dmg` with the Info.plist merge independently verified via
`plutil -p`.

**Manual verification performed**: screenshots at every recorder stage
(idle/ready/recording-with-live-timer/preview-with-native-transport-
controls/saved-with-full-custom-player) captured via the real-browser
Playwright harness and reviewed directly — not merely asserted by a
test. **Not performed** (requires real macOS GUI interaction this
environment cannot do): driving the packaged `.app` with a physical
microphone through a real System Settings permission dialog. If you
have terminal + GUI access to this Mac, the manual checklist worth
running is: launch `src-tauri/target/debug/bundle/macos/NexaNote.app`
(or `npm run tauri dev`), create a page, use the sidebar/slash-menu
"Audio" command, click **Record audio note → Start recording**, confirm
the real macOS microphone permission dialog appears (with the usage
description text above), speak for a few seconds, **Stop → Save to
page**, confirm the block plays back real audio, then **Replace** with
an unimportant local `.wav`/`.m4a` file to confirm import too.

## Next immediate action

Continue the voice-first brief's later phases in order: H (context-aware
Tab/indent), I (text alignment), J (centered layout/focus mode), K
(find and replace), L (professional table CSV import/export — the table
block itself already ships), M (table of contents — this is the same
work item as the earlier D.3.13 note below), N (page metrics). Table of
contents specifically: a derived, read-only right-panel/inline
component, not duplicated editor data — see the workspace preferences'
absence of a `showTableOfContents` field (deliberately not added until
this feature exists). No blockers for any of these; they're independent
of each other and of the now-complete audio slice.

## Safe resume command

```
cd /Users/macbook/Desktop/Projects/Nexa-Note
git status --short   # should be clean
git log -6 --oneline
npm run typecheck && npm run lint && cargo test && npm run test -- --run && npx playwright test
```

## Last verified Git state

- Toplevel: `/Users/macbook/Desktop/Projects/Nexa-Note` (confirmed via
  `git rev-parse --show-toplevel` before any write, every session)
- No git remote configured — nothing has been or will be pushed
- No destructive git operations were used this session
- `src-tauri/target/` contains a real debug build + `.app`/`.dmg` from
  this session's `npm run tauri build -- --debug` verification run —
  gitignored, not staged, harmless to leave or delete
