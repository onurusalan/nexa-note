# NexaNote Offline Whiteboard Architecture

## Status

**Implemented**: dependency install + real offline audit, database
schema, a full-page whiteboard editor (create, draw, autosave, favorite,
trash/restore with permanent delete, manual+automatic revisions), a
Whiteboards home view with sidebar navigation and a Trash tab, live
theme integration with NexaNote's own theme store, export/import
(`.excalidraw`/PNG/SVG, real downloads, real schema-validated import),
page-links from a whiteboard element to an existing NexaNote page,
attachment-pipeline-backed local images that survive a reload, an
embedded `whiteboardNote` block for normal pages (create/choose an
existing whiteboard, open the full editor from a lightweight preview),
locally-rendered PNG thumbnails on the home screen and embedded block
preview, and 5 curated built-in starter templates.

**Not yet implemented** (see "Known Gaps" below): saving one of your
own whiteboards as a reusable user template. This is an independent,
real slice of remaining work, not a stub or placeholder — nothing in
the shipped code claims it exists.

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
Excalidraw's own built-in `saveToActiveFile`, `loadScene`, `export`, and
`saveAsImage` menu items — never audited, so never shown. Export/import
is instead implemented as NexaNote's own explicit toolbar buttons (see
"Export/Import" below), each independently real and working.
`clearCanvas` (Excalidraw's own "clear this board" action) is left
enabled since it's a real, working, purely-local action.

## Export/Import

Four explicit toolbar buttons in `WhiteboardEditorView` (Import,
Export as `.excalidraw`, Export as PNG, Export as SVG) — not
Excalidraw's own built-in export dialog (disabled, see above, since
that dialog's own extra options were never audited).

- **`src/lib/whiteboard/whiteboardExportImport.ts`** does the actual
  work, using Excalidraw's own exported utilities
  (`serializeAsJSON`/`exportToBlob`/`exportToSvg`/`loadFromBlob`) —
  the same functions real Excalidraw's own UI uses internally, not a
  hand-rolled reimplementation.
- **Downloads** use the standard HTML `<a download>` + `Blob`/object-URL
  mechanism — no Tauri `dialog`/`fs` capability needed, matching every
  other zero-new-capability pattern in this app.
- **Import** uses a plain `<input type="file">` (the same
  zero-capability pattern the attachment pipeline already uses) and
  delegates schema validation/normalization to Excalidraw's own
  `loadFromBlob` rather than a hand-rolled parallel JSON schema check —
  it already defensively restores elements/appState and throws on
  genuinely unparseable input, caught here and reported as a typed,
  safe result (`too_large` / `invalid` / `success`) rather than an
  uncaught exception. A 50MB file-size bound rejects a clearly
  hostile/corrupt file before it's ever handed to the JSON parser.
- **Lazy-loading preserved**: `WhiteboardEditorView.tsx` (eagerly
  imported by `AppRoutes.tsx`) dynamically `import()`s both
  `whiteboardExportImport.ts` and `@excalidraw/excalidraw` itself
  (for `CaptureUpdateAction`) inside the export/import handlers,
  rather than at module top level — a top-level import here would
  have silently defeated the whole point of `WhiteboardCanvas` being
  `React.lazy()`-loaded. Caught for real during this slice: an eager
  top-level import broke `npm run test -- --run` (Vitest's Node-based
  module resolution failed on an internal Excalidraw dev-bundle ESM
  specifier), which is exactly the kind of eager-load regression this
  architecture is designed to avoid — fixed by making the import lazy,
  not by working around the resolution error another way.

Tested in `e2e/whiteboards.spec.ts`'s `export and import` block: a real
downloaded `.excalidraw` file is read back and its JSON validated
(`type: "excalidraw"`, real `elements` array); PNG/SVG downloads are
asserted by filename and (for SVG) real `<svg` content; a real
hand-written `.excalidraw` file is imported without error, and a
deliberately corrupt file produces the typed "isn't a valid whiteboard
export" message instead of a crash.

### Professional Export (Phase 11)

A fifth toolbar entry, "Export options," opens a real NexaNote dialog
(entire board or current selection, PNG/SVG, background/scale/padding,
a live dimension estimate with safety warnings) built on the same
`exportToBlob`/`exportToSvg` primitives above — never a second export
engine. See [WHITEBOARD_EXPORT.md](WHITEBOARD_EXPORT.md) for the full
design, including the structural selection-resolution policy, the
local-image/page-link privacy handling specific to this richer export
path, and the dimension safeguards that block an unsafely large
render before the WebView is ever asked to allocate it.

### Presentation Mode (Phase 12)

A sixth toolbar entry, "Present whiteboard," navigates the *same* live
Excalidraw viewport through real frames as slides (or the whole canvas
as one slide, frameless) — reusing Excalidraw's own `viewModeEnabled`
for a genuine read-only guarantee, never a second editor or an
overlay. See [WHITEBOARD_PRESENTATION_MODE.md](WHITEBOARD_PRESENTATION_MODE.md)
for the full design, including the deterministic slide-ordering
algorithm, keyboard/HUD/fullscreen/escape-layering behavior, and the
exact-restoration guarantee on exit.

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

## Page Links

Whiteboard elements can link to an existing NexaNote page. The link is
stored on the Excalidraw element's own `.link` field as
`nexanote://page/<uuid>` (`src/lib/whiteboard/pageLink.ts`,
`makePageLink`/`parsePageLink`) — a stable page id, never a title, so
renaming the target page never breaks the link.

- **Creating a link**: select an element, click **Link selection to
  page** in the toolbar. If nothing is selected, an inline error
  ("Select an element first...") is shown instead of silently doing
  nothing. `PageLinkPickerDialog` (reusing `SidePanel` and
  `usePageRepository().listPages()`) lists real page titles only —
  never raw UUIDs — and excludes trashed pages. Selecting a page
  writes the `nexanote://page/<uuid>` link onto every currently
  selected element via `ExcalidrawImperativeAPI.updateScene()`.
- **Opening a link**: `WhiteboardCanvas`'s `onLinkOpen` calls
  `event.preventDefault()` unconditionally — Excalidraw's default
  behavior (opening any link, including a real external URL, in a new
  tab) never fires. Only a link that `parsePageLink` recognizes as a
  well-formed `nexanote://page/<uuid>` URI navigates internally (via
  `navigate("/page/:id")`, after flushing pending autosave). A real
  external URL, or an unsafe scheme (`javascript:`, `file:`), is never
  auto-opened.
- **Deleted/trashed target pages**: no special-cased handling was
  needed — navigating to a trashed or deleted page id reuses
  `PageView`'s existing, already-tested error-state branch.

`parsePageLink`/`makePageLink` live in their own dependency-free module
rather than inside `WhiteboardCanvas.tsx`, so a plain Vitest unit test
(`src/lib/whiteboard/__tests__/pageLink.test.ts`) can import them
without pulling in `@excalidraw/excalidraw` (which must stay
lazy-loaded — see "Lazy Loading" above).

**Bug found and fixed while building this**: reading
`ExcalidrawImperativeAPI.getAppState().selectedElementIds` fresh at the
moment the (external, non-canvas) toolbar button is clicked reliably
returned an empty object, even with an element visibly selected on
canvas — clicking outside Excalidraw's own DOM appears to clear its
internal selection before the external click handler runs. Fixed by
tracking selection reactively: `WhiteboardCanvas` now takes an
`onSelectionChange` prop fired from the existing `onChange` callback
(which already receives live `appState` on every scene change,
selection changes included), and `WhiteboardEditorView` reads the
selection from a ref updated by that callback instead of querying the
API fresh.

## Local Images

Excalidraw's own persisted scene format deliberately never embeds file
bytes for a whiteboard: `serializeAsJSON(elements, appState, files,
"database")` — the mode `WhiteboardCanvas` always uses — strips `files`
from the JSON entirely (see `node_modules/@excalidraw/excalidraw`'s
`data/json.ts`). Without separate handling, an image pasted or dropped
into a whiteboard would render fine for the rest of that session and
then disappear the next time the whiteboard was opened.

Real persistence is wired through the *same* physical storage the rest
of NexaNote's attachments already use — reused, not duplicated:

- Migration `0008_whiteboard_files` adds a small `whiteboard_files`
  table: `(whiteboard_id, file_id) -> relative_path` (plus mime type,
  size, sha256, width, height). `file_id` is Excalidraw's own per-scene
  file identifier (the key in its `BinaryFiles` map).
- `src/lib/whiteboard/whiteboardImages.ts`'s `persistWhiteboardImageFile`
  invokes the Rust `import_attachment_from_bytes` command directly
  (bypassing `src/lib/attachments/attachmentService.ts`, since that
  module's pipeline requires a `pageId` — a whiteboard is not a page).
  The same hashing, content-sniffed validation, and hash-derived dedup
  every other attachment gets applies here too — including
  cross-feature dedup, since the physical file store is shared.
- `WhiteboardCanvas` exposes a new `onFilesChange` prop, fired from the
  same `onChange` callback as scene autosave, carrying Excalidraw's live
  `BinaryFiles` map. `WhiteboardEditorView` tracks which `fileId`s are
  already known (loaded on mount, or persisted earlier this session) in
  a ref and only imports genuinely new ones — a failed persist never
  blocks drawing or scene autosave, it just means that one file won't
  survive a reload.
- On load, `loadWhiteboardFiles` resolves every stored `relative_path`
  through `resolveAttachmentDisplayUrl` (the exact same
  `convertFileSrc`-based mechanism `ImageBlock.tsx` already uses for
  page attachments) and supplies the result as `initialData.files`, so
  Excalidraw can redraw the image without ever re-reading/re-encoding
  the bytes as base64.

**Deliberately not done**: widening the existing page-owned
`attachments` table (`page_id NOT NULL REFERENCES pages(id)`) to also
accept a whiteboard owner. That table is heavily tested and shipped;
loosening its `page_id` constraint (nullable + a mutually-exclusive-
owner CHECK, the standard SQLite table-rebuild migration 0004 already
used once) is a materially larger, riskier change than this session's
scope justifies for what is, at the storage layer, just another
`(owner, file) -> relative_path` mapping. A dedicated, small,
additive-only table achieves the same reuse of Rust's storage/hash/
dedup logic with far less blast radius.

## Embedded Whiteboard Block

`src/lib/blocks/whiteboardBlock.tsx` adds a `whiteboardNote` block
(`content: "none"`, same shape as every other custom block —
`imageBlock.tsx` et al.) to `nexaNoteBlockSchema`, reachable via the
slash menu ("Whiteboard", with aliases including "canvas"/"draw"/
"beyaz tahta"). It never renders Excalidraw inline:

- The block's only persisted state is `whiteboardId` (a prop, stored
  in `page_contents.content_json` exactly like the image block's
  `url`). No canvas, no Excalidraw import, no lazy `React.lazy()`
  boundary of its own — a page full of text should never pay any part
  of Excalidraw's bundle cost just by being opened.
- Before a whiteboard is attached, the block shows **Create new
  whiteboard** and **Choose existing…** — never a fake/disabled
  affordance. Choosing an existing board opens
  `WhiteboardPickerDialog` (mirrors `PageLinkPickerDialog`'s shape),
  listing real non-trashed whiteboards by title.
- Once attached, the block renders a small static preview card (title
  + a fixed icon — no thumbnail yet, see "Known Gaps") that opens the
  real, already-lazy-loaded full editor (`/whiteboards/:id`,
  `WhiteboardEditorView`) on click, plus a **Change whiteboard** action
  to re-open the picker.
- `WhiteboardRepository.linkPageWhiteboard(pageId, blockId, whiteboardId)`
  records the same fact in `page_whiteboards` (migration 0007) as a
  reverse index — the block's own prop is what actually drives
  rendering; nothing currently reads `page_whiteboards` back, matching
  that table's own original "reserved for this" doc comment.

## Thumbnails

A small, locally-rendered PNG preview of a whiteboard's current scene
replaces the fixed icon on the Whiteboards home screen (both the
"Boards" and "Trash" tabs) and on the embedded page block's preview
card once one exists.

- Migration `0009_whiteboard_thumbnails` adds a single nullable
  `thumbnail_data_url TEXT` column to `whiteboards` — a plain `ADD
  COLUMN`, no table rebuild (unlike migrations 0004/0008, nothing here
  narrows an existing constraint). Stored as a data URL directly on the
  row rather than through the attachment pipeline: a thumbnail is a
  small, fully-derived cache artifact (always regenerable from
  `scene_json`), not a user-provided asset — it does not need
  hash-based dedup, a `relative_path`, or its own lifecycle, just
  overwriting whenever regenerated.
- `src/lib/whiteboard/whiteboardThumbnail.ts`'s `renderWhiteboardThumbnail`
  calls Excalidraw's own `exportToBlob` (`maxWidthOrHeight: 320`,
  `mimeType: "image/png"`) and reads the result back as a data URL via
  `FileReader`. Same lazy-import discipline as
  `whiteboardExportImport.ts`: this module imports
  `@excalidraw/excalidraw` at module scope, so it is only ever reached
  through a dynamic `await import(...)`, never a static top-level
  import, from `WhiteboardEditorView.tsx` (an eagerly-loaded file).
  Returns `null` for an empty scene, so an untouched whiteboard keeps
  the fixed icon rather than showing a blank thumbnail.
- Generation is triggered on the explicit **Back to Whiteboards**
  button (awaited before navigating, so the home screen's next fetch
  is guaranteed to see the fresh thumbnail — verified in
  `e2e/whiteboards.spec.ts`) and, best-effort, on every unmount of the
  editor view (browser back/forward, closing the window) via the same
  ref-based approach `apiRef.current` already relies on elsewhere in
  this file — reading the live API instance during an unmount cleanup
  works because refs are not cleared by unmount.

**Real, reproducible Playwright finding while testing this**: a
force-clicked tool-select immediately after a freshly-mounted
whiteboard canvas can silently fail to register the following
mouse-drag as a real element — `getSceneElements()` comes back empty
even though the "Saved" indicator still appears (an unrelated
`appState` change, e.g. tool selection, is enough to trigger a save).
A real, non-forced click anywhere in the toolbar first reliably avoids
this. The existing "page links" test already did this by coincidence
(it always clicks "Link selection to page" — which produces the
"select an element first" alert — before drawing); the same warm-up
click was added to the new thumbnail test after this was traced to be
the actual, load-bearing difference between a flaky and a reliable
draw-then-verify sequence, not a red herring.

## Templates

`src/lib/whiteboard/templates.ts` defines **20 built-in starter
templates** (expanded from an original curated set of 5 in a later
session — see "Template Gallery Expansion" below): **Kanban Board**,
**SWOT Analysis**, **Retrospective**, **Mind Map**, **Flowchart
Starter**, **Project Roadmap**, **User Journey**, **Business Model
Canvas**, **Organization Chart**, **Decision Tree**, **Timeline**,
**Weekly Planning**, **Goal Planning**, **Study Plan**, **Product
Planning**, **Meeting Agenda**, **Software Architecture**, **Pros and
Cons**, **Eisenhower Matrix**, and **Customer Persona**. Each is a
real, pre-arranged layout (columns, quadrants, connected shapes with
labels) built from plain data, not a title dropped on an empty canvas —
enforced by a Vitest test asserting every template has more than one
element, unique element ids, and positive shape dimensions. Every
template also carries one of `TEMPLATE_CATEGORIES` (Planning/Business/
Software/Education/Meetings/Brainstorming/Other), the same vocabulary
user-saved templates use.

- **No dependency on `@excalidraw/excalidraw`**: a template is just a
  hand-built `scene_json` string. This works because Excalidraw's own
  `restore()` (already called internally whenever any scene loads — see
  `data/json.ts`'s `restoreElement`/`restoreElementWithProperties`)
  fills in every element property not specified (`id`, `seed`,
  `strokeColor`, `roundness`, etc.) with sane defaults, so a template
  only needs to specify what actually matters: type, position, size,
  text, and color. This keeps `TemplatePickerDialog.tsx` — opened from
  the eagerly-loaded `WhiteboardsHomeView.tsx` — completely free of
  Excalidraw's runtime.
- **Picking a template creates a brand-new, ordinary whiteboard**
  (`is_template = 0`), not a reference to some template row — the
  existing `createWhiteboard(title, sceneJson)` repository method
  already accepted an initial scene from the core slice; only
  `useWhiteboards`' `createWhiteboard` hook needed widening to pass
  those two optional arguments through.
- `whiteboards.is_template`/`template_category` were reserved (unused)
  when the built-in gallery above shipped, and are now used by
  **user-saved templates** — see
  [USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md).

### Template Gallery Expansion

Grown from the original 5 built-in templates to 20 (15 more, added a
later session): **Project Roadmap**, **User Journey**, **Business
Model Canvas**, **Organization Chart**, **Decision Tree**,
**Timeline**, **Weekly Planning**, **Goal Planning**, **Study Plan**,
**Product Planning**, **Meeting Agenda**, **Software Architecture**,
**Pros and Cons**, **Eisenhower Matrix**, **Customer Persona** — each
built from the same small set of hand-written helper functions
(`rect`/`ellipse`/`diamond`/`label`/`arrow`) the original 5 already
established. Once the gallery reached 20 items, `TemplatePickerDialog.tsx`
gained a search box and a category filter. It was later fully rebuilt
into the professional gallery described in "Professional Template
Gallery" below.

### Visual Quality Redesign

All 20 built-in templates were later fully redesigned (a separate
session — see `docs/WHITEBOARD_QUALITY_AUDIT.md` for the findings that
motivated it) on top of a new design-token system and template
-construction component library — see
[WHITEBOARD_DESIGN_SYSTEM.md](WHITEBOARD_DESIGN_SYSTEM.md) and
[WHITEBOARD_TEMPLATE_FRAMEWORK.md](WHITEBOARD_TEMPLATE_FRAMEWORK.md).
The original `rect`/`ellipse`/`diamond`/`label`/`arrow` helpers were
replaced by real bound-text cards/sections/badges/connectors (real
Excalidraw `containerId`/`boundElements` bindings, not free text
floating on top of an unrelated shape), real example content in place
of placeholders (`"Idea 1"`, `"Sub-goal 1"`, empty cards), and
consistent typography/spacing/color drawn from the shared token
system. Every template id, title, and category is unchanged, so this
was a content/rendering upgrade, not a breaking change to anything
that already referenced a specific template.

### Template Customization

Whiteboards built from templates can be restyled with a curated preset
picker (the "Customize template" toolbar button) — see
[WHITEBOARD_CUSTOMIZATION.md](WHITEBOARD_CUSTOMIZATION.md) for the
full design, including how template-authored elements are safely
identified via a versioned `customData` tag, the 7 style presets, the
3 customization scopes, and a real undo-history integration bug that
was found and fixed (not merely tested around) during this work.

### Layout Tools

Selections of 2+ shapes can be aligned, distributed, matched in size,
stacked, arranged into a grid, tidied in one action, or auto-laid-out
as a diagram from the "Layout tools" toolbar button — see
[WHITEBOARD_LAYOUT_TOOLS.md](WHITEBOARD_LAYOUT_TOOLS.md) for the full
design, including how bound connectors are kept attached to shapes
that move (a real Excalidraw integration gap discovered and fixed
here, not assumed away) and how diagram auto-layout distinguishes a
real graph from a selection it must refuse to lay out.

### Component Library

A searchable library of 18 reusable, editable component patterns
(Planning/Meetings/Product/Software/Diagram/Education) is available
from the "Components" toolbar button — see
[WHITEBOARD_COMPONENTS.md](WHITEBOARD_COMPONENTS.md) for the full
design, including how insertion position is computed from Excalidraw's
own viewport APIs and why inserted elements are run through
Excalidraw's own `restoreElements()` before joining the live scene.

### Connector Bindings

Structural connectors across the built-in templates (Mind Map,
Flowchart Starter, User Journey, Organization Chart, Decision Tree,
Goal Planning, Software Architecture) use real, reciprocal Excalidraw
`startBinding`/`endBinding`/`boundElements` relationships. Connectors
can also be styled via 7 presets, carry one real bound label, and (for
a real, metadata-recognized decision node) new Yes/No/custom branches
can be created directly from the toolbar — see
[WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md) for the full
structural-vs-decorative audit, the movement/resize/auto-layout proof
against the real template scenes, and the connector preset/label/
decision-branch systems built on top of it.

### Professional Template Gallery

`TemplatePickerDialog.tsx` ("New from template") is a real gallery,
not a text list: Built-in/My Templates tabs, Turkish-aware search, a
category filter, real rendered scene thumbnails (cached, bounded
concurrency), a full read-only preview dialog, a bounded Recently Used
list, and user-template management (rename/duplicate/export/delete)
reusing `WhiteboardsHomeView`'s existing handlers rather than a second
implementation. See
[WHITEBOARD_TEMPLATE_GALLERY.md](WHITEBOARD_TEMPLATE_GALLERY.md) for
the full design.

## User-Saved Templates

Turning one of *your own* whiteboards into a reusable template — a
materially different, separate feature from the static built-in
gallery above. Full details, including the privacy-scan/strip flow for
page links and local images, in
[USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md).

## Blank-Whiteboard Onboarding

A genuinely blank whiteboard shows a compact starter surface (Start
from template, add a sticky/text/diagram node/image/page link, open
the component library, view keyboard shortcuts) — a normal flow
element above the canvas, not an overlay on top of it (an overlay
version reliably intercepted clicks meant for Excalidraw's own
toolbar — a real bug found and fixed during this phase). Every action
reuses an existing flow; dismissal never touches `scene_json`,
revisions, or the thumbnail. Full design in
[WHITEBOARD_ONBOARDING.md](WHITEBOARD_ONBOARDING.md).

## Known Gaps / Deferred Scope

Explicitly not implemented, and not silently stubbed — see
[USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md) "Known
Gaps" for user-template-specific gaps (e.g. imported images are not
carried over).

## Testing

- **Vitest**: `src/db/__tests__/migration0007.test.ts` (8 tests — fresh
  apply, idempotence, CHECK constraints, cascade deletes on both
  `whiteboard_id` and `page_id`), `src/db/__tests__/migration0008.test.ts`
  (7 tests — fresh apply, idempotence, mime-type CHECK, unknown-owner
  rejection, cascade delete, cross-whiteboard dedup),
  `src/db/__tests__/migration0009.test.ts` (3 tests — fresh apply with
  existing rows defaulting to `NULL`, idempotence, store/retrieve a
  data URL), `src/repositories/__tests__/whiteboardRepository.test.ts`
  (28 tests — full CRUD, hash-deduplicated saves, favorite/trash/restore,
  manual + automatic revision policy including the "already up to date"
  and "interval not yet elapsed" branches, `whiteboard_files` save/list/
  upsert/cascade, `linkPageWhiteboard` insert/upsert, and
  `saveWhiteboardThumbnail` store/retrieve/not-found/leaves-`updated_at`
  branches, and a full create+get round-trip for every built-in
  template), `src/lib/whiteboard/__tests__/pageLink.test.ts` (5 tests —
  valid link, null/undefined/empty, external URL rejection, unsafe
  scheme rejection, malformed URI rejection),
  `src/lib/whiteboard/__tests__/templates.test.ts` (25 tests, expanded
  for the visual-quality redesign — full `validateScene` structural
  validation across all 20 templates, a check that no generic
  placeholder text survived the redesign, and a per-template content
  test for every one of the 20 templates' specific "must include"
  requirements), `src/lib/whiteboard/__tests__/designTokens.test.ts`
  (14 tests), `src/lib/whiteboard/__tests__/templateComponents.test.ts`
  (29 tests), `src/lib/whiteboard/__tests__/templateValidation.test.ts`
  (22 tests) — see
  [WHITEBOARD_DESIGN_SYSTEM.md](WHITEBOARD_DESIGN_SYSTEM.md) and
  [WHITEBOARD_TEMPLATE_FRAMEWORK.md](WHITEBOARD_TEMPLATE_FRAMEWORK.md)
  for what these cover.
- **Playwright** (`e2e/whiteboards.spec.ts`, WebKit, 15 tests): empty
  state → create → real canvas renders; drawing a shape, navigating
  away, and reopening the whiteboard (autosave round-trip); favorite +
  move-to-trash updates the home view; Trash tab empty state + restore;
  Trash tab permanent delete with confirmation; live theme integration
  (default light, Dark via Settings, back to Light, all without a
  reload); export as `.excalidraw`/PNG/SVG (real downloads, real
  content asserted); import (a real valid file loads without error, a
  corrupt file produces a typed error message); page links (an inline
  error when nothing is selected, then linking a drawn element to a
  real page via the picker); a real clipboard-pasted image persisted
  through the attachment pipeline and surviving a full unmount/remount
  of the editor view; a locally-rendered PNG thumbnail (a real
  `data:image/png;base64,...`, not a placeholder) replacing the fixed
  icon after drawing and navigating away, and an untouched whiteboard
  keeping the fixed icon rather than a blank image; creating a
  whiteboard from a template (the picker lists between 4 and 6 items,
  selecting one opens the real editor with the template's title and a
  real canvas); **the network audit** (drawing two shapes and typing
  non-ASCII text, asserting zero external requests) — this is the
  definitive verification for this entire dependency's offline-safety
  claim.
- **Playwright** (`e2e/whiteboardBlock.spec.ts`, WebKit, 2 tests): the
  slash menu inserts the block, "Create new whiteboard" leads to
  opening the real full editor from the preview card; a second block on
  the same page chooses the first block's whiteboard via "Choose
  existing…" rather than creating a duplicate.
