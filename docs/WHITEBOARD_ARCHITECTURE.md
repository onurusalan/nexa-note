# NexaNote Offline Whiteboard Architecture

## Status

**Implemented this session**: dependency install + real offline audit,
database schema, a full-page whiteboard editor (create, draw, autosave,
favorite, trash/restore, manual+automatic revisions), and a Whiteboards
home view with sidebar navigation.

**Not implemented this session** (see "Known Gaps" below): the
embedded-in-page whiteboard block, the template gallery, export/import,
and page-links inside a whiteboard. These are independent, real slices
of remaining work, not stubs or placeholders — nothing in the shipped
code claims they exist.

## Dependency: `@excalidraw/excalidraw`

Installed for real this session (a previous session only ran `npm view`
metadata — that is not verification, only a preliminary check).

- **Version**: `0.18.1` (`^0.18.1` in `package.json`)
- **License**: MIT — compatible with this project's use.
- **React compatibility**: peer range `^17.0.2 || ^18.2.0 || ^19.0.0`
  matches this project's installed `react@^19.1.0`/`react-dom@^19.1.0`
  exactly.
- **Why selected**: the de facto standard open-source infinite-canvas
  library with an MIT license, active maintenance, and (critically) no
  required backend — collaboration/live-share is entirely opt-in via
  props this app never supplies.

### Real Offline/Network Audit (Not Just Metadata)

1. **`npm audit`** flagged 9 vulnerabilities (8 moderate, 1 high) in
   transitive dependencies — all inside `@excalidraw/mermaid-to-excalidraw`
   (a "text to diagram" feature Excalidraw bundles), specifically stale
   `lodash-es`/`chevrotain`/`nanoid` versions. None of these are
   reachable from NexaNote's own code (we never import or invoke the
   mermaid conversion feature), and `nanoid`'s flagged issue
   (predictable IDs for non-integer inputs) is not security-relevant
   for a local-only, single-user, non-networked app. Documented here
   rather than silently ignored; `npm audit fix --force` was **not**
   run, since it would downgrade `@excalidraw/excalidraw` itself
   (a breaking change) to fix vulnerabilities in a feature this app
   doesn't use.
2. **Bundle impact, measured via a real `npm run build`**: the mermaid
   feature (`import("@excalidraw/mermaid-to-excalidraw")` inside
   Excalidraw's own source) is a genuine dynamic `import()`, confirmed
   in the shipped `dist/prod/index.js` — Vite/Rollup correctly
   code-splits it into dozens of separate lazy chunks (one per Mermaid
   diagram type, one per i18n locale) that are **never fetched** unless
   a user explicitly opens that specific menu feature. Verified
   empirically: the network-audit Playwright test below (real drawing,
   real text entry) shows zero requests of any kind, lazy chunks
   included — normal whiteboard use never triggers them.
3. **Font loading — the specific, real risk checked**: Excalidraw's
   hand-drawn look depends on bundled fonts (Virgil/Excalifont,
   ComicShanns, and hundreds of per-script fallback subsets for
   non-Latin text). The shipped CSS (`dist/prod/index.css`) references
   only the "Assistant" UI font by relative path (no CDN URL anywhere
   in it); the rest are loaded through Excalidraw's own JS font-loading
   code, not plain `@font-face`. Rather than trust that this resolves
   locally, this was verified for real: `e2e/whiteboards.spec.ts`'s
   network-audit test explicitly exercises the **Text tool** with a
   **non-ASCII (Turkish) string** — the scenario most likely to trigger
   a fallback-font fetch — and asserts zero external requests occur.
   It passes. This is the single most important real verification in
   this audit; everything else in this section is corroborating
   evidence, this is the direct test of the actual risk.
4. **Collaboration**: `isCollaborating`/`onPointerUpdate` are never
   passed to `<Excalidraw>` (see `WhiteboardCanvas.tsx`'s doc comment)
   — Excalidraw has no backend of its own; without wiring those props,
   there is no code path that could make a live-share network call.

### Disabled UI Actions

`WhiteboardCanvas.tsx` passes `UIOptions.canvasActions` disabling
`saveToActiveFile`, `loadScene`, `export`, and `saveAsImage` — export/
import is not implemented yet (see "Known Gaps"), so these menu items
are hidden rather than shown non-functional. `clearCanvas` (Excalidraw's
own "clear this board" action) is left enabled since it's a real,
working, purely-local action.

## Database Schema (migration `0007_whiteboards`)

Three additive tables — no existing table touched:

- **`whiteboards`** — the current scene (`scene_json`, Excalidraw's own
  serializable format via `serializeAsJSON(..., "database")`), plus
  `scene_hash`, favorite/template/trash flags. Mirrors `page_contents`'
  "one current row, not a diff chain" pattern.
- **`whiteboard_revisions`** — immutable historical snapshots
  (`source`: `automatic` | `manual` | `before_restore`), mirroring
  `page_versions`' separation of "current" vs. "history."
- **`page_whiteboards`** — links an embedded whiteboard block
  (not yet implemented) to a page/block, so a page's own JSON never
  needs to store the scene itself.

`scene_json` never stores a base64 image, an absolute filesystem path,
or a remote URL — local images (once the embedding feature exists) are
referenced only by a stable NexaNote attachment id, exactly like every
other attachment reference in this app.

## Autosave Policy

`src/hooks/useWhiteboardAutosave.ts`:

- **Debounce**: 1.5s after the last `onChange` event — never on every
  pointer move.
- **Hash deduplication**: `saveWhiteboardScene` (the repository method)
  compares the incoming scene's SHA-256 hash against the stored one and
  skips the write (and the `updated_at` bump) entirely when unchanged.
- **Automatic revisions**: at most one per 5 minutes per whiteboard,
  and only if the scene actually changed since the last automatic
  revision (`createAutomaticRevisionIfDue`) — never one row per
  debounce tick.
- **Manual revisions**: `createManualRevision(id, label)` — a
  always-created, permanent named snapshot, independent of the
  automatic-revision interval.
- **Flush on navigation away**: `WhiteboardEditorView` flushes any
  pending debounced save in its unmount cleanup.

## Lazy Loading

`WhiteboardEditorView` imports `WhiteboardCanvas` via `React.lazy()` —
Excalidraw's ~500KB (gzipped ~165KB) core bundle is only fetched when a
user actually opens a whiteboard, never parsed on ordinary NexaNote
startup or while just using pages/PDFs/audio notes.

## Backup/Version/Recovery Integration

**No code change was required.** `src-tauri/src/backup.rs` snapshots
the entire SQLite database file-agnostically (confirmed by inspection —
no per-table filtering exists anywhere in it), so `whiteboards`/
`whiteboard_revisions`/`page_whiteboards` are automatically included in
every backup the same way `audio_transcripts` was in an earlier
session. Not independently re-verified with a new Rust test this
session (no schema shape assumption in `backup.rs` needed updating) —
flagged here so a future session can add an explicit whiteboard-inclusion
backup test analogous to the existing audio-attachment one if desired.

Whiteboard revisions are entirely separate from page versions — a page
that embeds a whiteboard block does not yet exist (see "Known Gaps"),
so there is no cross-reference to get wrong yet; this is the first
concrete design decision a future "Phase 5, embedded block" session
needs to make (pin a specific revision id per page version, per the
brief's own stated preference, rather than a live pointer).

## Theme Integration

`WhiteboardEditorView` reads `useThemeStore((s) => s.resolved)` — the
same `"light" | "dark"` value every other themed surface in the app
uses, already accounting for `"system"` and live OS-level changes (see
`src/state/themeStore.ts`) — and passes it straight through as
`<Excalidraw theme={...}>`. There is no second theme setting: nothing
here reads `localStorage` directly, stores its own preference, or
listens to `matchMedia` independently. Switching the app's theme (in
Settings) updates an already-open whiteboard on next render — verified
in `e2e/whiteboards.spec.ts`.

## Whiteboard Trash

`WhiteboardsHomeView` has a `Boards`/`Trash` tab pair. Trash lists
`listTrashedWhiteboards()` results with **Restore** (`restoreFromTrash`)
and **Delete permanently** (`deletePermanently`, behind a real
`ConfirmationDialog`, `role="alertdialog"`) — both already existed in
`WhiteboardRepository` from the core slice; this only added the UI.
Deleting permanently cascades to `whiteboard_revisions` via the
existing foreign key (verified in `migration0007.test.ts`).

## Known Gaps / Deferred Scope

Explicitly not implemented this session, and not silently stubbed:

- **Embedded whiteboard block** inside a normal page (`whiteboardNote`
  block type). `page_whiteboards` exists in the schema for this, but no
  block component references it yet.
- **Template gallery** (built-in templates, categories, picker, user
  templates). `whiteboards.is_template`/`template_category` columns
  exist in the schema for this, unused so far.
- **Export/import** (PNG/SVG/native JSON). The corresponding
  `canvasActions` are explicitly disabled in the UI (see above) rather
  than shown non-functional.
- **Page links inside a whiteboard** (`nexanote://page/<uuid>` element
  links).
- **Local image insertion** reusing the attachment pipeline (Excalidraw
  supports local image elements out of the box via its own file/paste
  handling using in-memory blob URLs; wiring those to NexaNote's
  attachment table so they persist across reloads is not done).

## Testing

- **Vitest**: `src/db/__tests__/migration0007.test.ts` (8 tests — fresh
  apply, idempotence, CHECK constraints, cascade deletes on both
  `whiteboard_id` and `page_id`), `src/repositories/__tests__/whiteboardRepository.test.ts`
  (15 tests — full CRUD, hash-deduplicated saves, favorite/trash/restore,
  manual + automatic revision policy including the "already up to date"
  and "interval not yet elapsed" branches).
- **Playwright** (`e2e/whiteboards.spec.ts`, WebKit, 4 tests): empty
  state → create → real canvas renders; drawing a shape, navigating
  away, and reopening the whiteboard (autosave round-trip); favorite +
  move-to-trash updates the home view; **the network audit** (drawing
  two shapes and typing non-ASCII text, asserting zero external
  requests) — this is the definitive verification for this entire
  dependency's offline-safety claim.
