# NexaNote — Local Files and PDF Viewer Architecture (Phase B)

Generic local file attachments (PDF, plain text/markdown/CSV/JSON, ZIP/
DOCX/XLSX/PPTX) and a fully offline embedded PDF viewer, built directly on
top of the Phase 2C1 image attachment foundation
([ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md)) and the Phase A
transactional persistence work
([PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md)). This
document covers everything specific to Phase B; it does not repeat what
those two documents already establish (attachment URI design, hash-based
storage, dedup, staging-then-finalize writes, the Rust transactional
connection) except where Phase B changed it.

## Official APIs Verified Before Implementation

- **`pdfjs-dist`** — installed `6.1.200`, license **Apache-2.0** (verified
  against the package's own bundled `LICENSE` file). Mozilla's official
  PDF.js distribution.
- **PDF.js worker + Vite**: the officially documented pattern —
  `import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"`,
  then `pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl` — was used
  verbatim (`src/lib/pdf/pdfWorker.ts`). Verified in this repository's
  actual `npm run build` output: the worker is emitted as its own
  content-hashed local asset (`dist/assets/pdf.worker.min-*.mjs`), never a
  CDN URL.
- **PDF.js `getDocument`/`onPassword`/`getTextContent`/`getMetadata`
  APIs**: read from `node_modules/pdfjs-dist/types/src/pdf.d.ts` directly
  (not from memory) before use — confirmed exact parameter shapes,
  including that `RenderParameters` in this version requires a `canvas`
  property (not only the older `canvasContext`-only shape).
- **`zip` crate** (Rust) — installed `8.6.0`, license **MIT**. Used only
  to read a ZIP archive's central-directory entry *names* (no
  decompression codec compiled in) to distinguish DOCX/XLSX/PPTX from a
  plain ZIP.
- **BlockNote custom block API** (`createReactBlockSpec`) — same API
  already used for the Phase 2C1 image block; no new BlockNote API
  surface was needed for PDF/file blocks. BlockNote's stock `file` block
  type was deliberately *not* used (see "Slash Menu" below) — both new
  block types (`pdf`, `genericFile`) are fully custom, for the same
  reason the image block is custom: precise control over missing-file/
  replace/reveal handling BlockNote's stock blocks don't provide.
- **Existing Rust attachment commands and capability model** — read in
  full before extending (`src-tauri/src/attachments.rs`,
  `src-tauri/capabilities/default.json`) — see "Capability Changes" below
  for what changed and, more importantly, what didn't.

## Migration

**`0004_generalize_attachments`** (`src/db/migrations/0004_generalize_attachments.ts`).
Migrations 0001–0003 were not modified. SQLite has no
`ALTER TABLE ... ALTER COLUMN`/`ADD CONSTRAINT`, so widening `mime_type`'s
CHECK and making `width`/`height` nullable required the standard SQLite
table-rebuild pattern (new table → copy rows → drop old → rename new →
recreate indexes), run inside the migration runner's existing
per-migration transaction — atomic by construction, same guarantee
migration 0003's plain `CREATE TABLE` had.

New/changed columns:

- `kind TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'generic_file'))`
- `width`/`height` — now nullable, with a combined `CHECK` requiring both
  present for `kind = 'image'` and both absent otherwise (a database-level
  version of the same invariant `src/domain/attachment.ts`'s TypeScript
  types encode).
- `page_count INTEGER NULL` — reserved for PDFs; **never populated by the
  import pipeline** (see "Page Count" below).
- `mime_type`'s `CHECK` widened to the full Phase B allow-list (below)
  plus the pre-existing four image types.

Every existing (Phase 2C1) row is backfilled with `kind = 'image'` and
`page_count = NULL`; every other column is copied unchanged — verified
against the real, pre-existing user database during runtime verification
(see "Runtime Verification" below), not only against test fixtures.

Migration tests (`src/db/__tests__/migration0004.test.ts`, 12 tests) cover:
upgrading a database with real Phase 2C1 image rows and verifying every
column is preserved exactly (including the foreign key to `pages`); new
PDF/generic-file rows accepted; invalid `kind` rejected; negative size
rejected; invalid `page_count` rejected; the image/non-image combined
`width`/`height` CHECK in both directions; the new `idx_attachments_kind`
index exists; running the full migration set twice is idempotent; and a
forced failure partway through migration 0004 rolls back to leave the
*original* Phase 2C1 schema and data completely intact (verified via
`PRAGMA table_info` showing no `kind` column after rollback).

## Attachment Model

`src/domain/attachment.ts`'s `Attachment`/`CreateAttachmentInput` gained
`kind: AttachmentKind` (`"image" | "pdf" | "generic_file"`), nullable
`width`/`height`, and nullable `pageCount`. `AttachmentRepository`'s
public interface (`createAttachment`/`getAttachmentById`/
`listAttachmentsForPage`) is unchanged — one repository, not competing
per-kind repositories, matching Phase 2C1's design.

## Storage Structure

Extends the existing hash-sharded tree with two new kind directories,
sharing the same `staging/` directory and the same atomic
stage-then-finalize/dedup logic (factored into one shared
`finalize_into` helper in `src-tauri/src/attachments.rs` — Phase 2C1 had
this inlined for images only):

```
attachments/
  images/<hash[0:2]>/<hash[2:4]>/<hash>.<ext>   (unchanged from Phase 2C1)
  pdf/<hash[0:2]>/<hash[2:4]>/<hash>.pdf
  files/<hash[0:2]>/<hash[2:4]>/<hash>.<ext>
  staging/
```

No original filename, page ID, or page title ever appears in a physical
path — identical guarantee to Phase 2C1.

## Supported Generic File Formats

Conservative initial allow-list (`ALLOWED_GENERIC_FILE_MIME_TYPES` in
`src/domain/attachment.ts`, enforced independently in Rust):

| Extension | MIME | Validation |
|---|---|---|
| `.txt` | `text/plain` | Real content: no NUL bytes, valid UTF-8 |
| `.md` | `text/markdown` | Same |
| `.csv` | `text/csv` | Same |
| `.json` | `application/json` | Same (**not** required to parse as valid JSON — attachment is storage, not editor validation; a `.json` file with invalid JSON syntax is still accepted) |
| `.zip` | `application/zip` | Real ZIP central-directory signature (`PK\x03\x04`) parsed via the `zip` crate |
| `.docx` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | Valid ZIP **and** contains a `word/` entry |
| `.xlsx` | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | Valid ZIP **and** contains an `xl/` entry |
| `.pptx` | `application/vnd.openxmlformats-officedocument.presentationml.presentation` | Valid ZIP **and** contains a `ppt/` entry |

An arbitrary ZIP renamed to `.docx` is stored as `application/zip`, not
trusted as a Word document, because the required internal entry is
checked independently of the claimed extension.

Text-format detection currently relies on the *claimed* extension plus a
real content check (no NUL bytes, valid UTF-8) — there is no reliable
universal magic-byte signature for plain text the way there is for
binary formats, so extension + content-plausibility is the documented
policy, not a gap. Rejected regardless of extension: any file whose
content matches a known dangerous binary signature (below), any
unrecognized ZIP-based container, and any extension not on this table.

No preview is ever offered for a generic file — it renders as a
professional file card (icon, original filename, type, size, added date,
caption, actions) only. Nothing about the task requires or permits
claiming preview support for a format this app cannot safely render.

## Rejected Formats and Dangerous-Binary Signatures

`reject_dangerous_binary` in `src-tauri/src/attachments.rs` checks, before
any extension-based logic runs:

- Mach-O executables/fat binaries (all four magic byte orders)
- PE/Windows executables (`MZ` header)
- ELF executables
- macOS `.pkg` installers (XAR magic `xar!`)
- ISO 9660 disk images (`CD001` at the standard 32 KiB system-area offset)
- Apple Disk Images / UDIF (`koly` trailer signature in the last 512 bytes)

This is documented, explicit defense-in-depth against a renamed
executable/installer being attached as a "document" — **not** an
antivirus claim or a general malware scanner. Symbolic links, directories,
and device files are structurally unreachable through this pipeline in
the first place: every import source (file picker, drag-and-drop,
clipboard) delivers a browser `File`/`Blob` object via `File.arrayBuffer()`,
never a filesystem path a symlink could be dereferenced from.

## PDF Validation

`store_pdf` in `src-tauri/src/attachments.rs` checks a real `%PDF-`
signature (first 5 bytes) and the size limit. **Deliberately does not**
implement a full PDF structural parser in Rust — "can PDF.js actually
load and render it" is checked by PDF.js itself on the frontend when the
document is opened, which is both the actual authority or this app (the
viewer *is* PDF.js) and avoids duplicating a large, security-sensitive
parser into two languages. A file that passes the signature check but is
otherwise malformed surfaces as a `PdfLoadError`/"This PDF could not be
opened" state in the viewer (`usePdfDocument`'s `error` status), never
silently accepted as valid.

## Size Limits

| Kind | Limit | Constant |
|---|---|---|
| Image | 25 MB (unchanged) | `MAX_IMAGE_SIZE_BYTES` |
| PDF | 150 MB | `MAX_PDF_SIZE_BYTES` |
| Generic file | 100 MB | `MAX_GENERIC_FILE_SIZE_BYTES` |

Enforced independently in both Rust (`src-tauri/src/attachments.rs`, the
real authority) and TypeScript (`src/lib/attachments/attachmentService.ts`,
a client-side fast-fail check only — Rust always re-validates). A
150 MB PDF is never read fully into React state: bytes are transferred
once (frontend → Rust, for import), written straight to disk in Rust,
and thereafter the viewer only ever holds one rendered page's canvas
data plus PDF.js's own internal document handle — never the whole file
as a JS byte array a second time.

## Import Pipeline

One unified pipeline, extended (not duplicated) from Phase 2C1:
`importAttachmentFile` (`src/lib/attachments/attachmentService.ts`) reads
a `File`'s bytes, sends them to the single Rust command
`import_attachment_from_bytes` (also unchanged in name/shape — it now
sniffs and validates all three kinds, not only images), and creates the
attachment metadata row with whatever `kind` Rust determined via real
content sniffing. Every source — file picker (each block's own hidden
`<input type="file">`), drag-and-drop, Replace — funnels through this one
function. Clipboard paste remains image-only (see "Clipboard Behavior").

## Rust Commands

- `import_attachment_from_bytes` (extended, not renamed) — now dispatches
  to `store_image`/`store_pdf`/`store_generic_file` based on real content
  sniffing (image magic bytes → `%PDF-` signature → generic-file
  extension+content check, in that order).
- `reveal_attachment_in_finder` (**signature changed**) — now takes
  `attachment_id: String` instead of `relative_path: String`. Looks up
  the relative path itself via a direct query against the Phase A
  `DbState` connection (`SELECT relative_path FROM attachments WHERE id = ?1`),
  then independently canonicalizes and re-verifies the result stays
  inside the attachments root before doing anything with it — the
  frontend caller (`src/lib/blocks/imageBlock.tsx`,
  `pdfBlock.tsx`, `genericFileBlock.tsx`) was updated to pass
  `attachmentId` instead of a path it read from the repository itself.
  This is a strictly stronger security boundary than the Phase 2C1
  version: the frontend can no longer supply *any* path-shaped value,
  correct or not — only an opaque UUID that must resolve through the
  database.
- `open_attachment_external` (new) — identical resolution/validation
  path as `reveal_attachment_in_finder`, opens the resolved file with the
  OS default application (`open <path>` on macOS, via
  `std::process::Command` — the same mechanism already used for reveal,
  not a new capability).

No command accepts a raw filesystem path from the frontend. No
`execute_sql`/`read_any_path`/`write_any_path`/`execute_shell` command
exists or was added.

## Capability Changes

**None.** No new `fs:*`/`dialog:*`/`shell:*`/`process:*` permission was
added to `src-tauri/capabilities/default.json`. `open_attachment_external`
and the generalized `reveal_attachment_in_finder` are plain
`#[tauri::command]` functions using `std::process::Command` directly —
identical mechanism, identical zero-extra-capability posture as Phase
2C1's reveal command.

## CSP Changes

`tauri.conf.json`'s `security.csp`:

- `worker-src 'self' blob:` — added. PDF.js's worker is loaded from a
  same-origin bundled asset (`'self'` covers this); `blob:` is retained
  as a documented allowance for the worker-loading fallback path some
  bundler/browser combinations take, not because a remote worker is ever
  used. No CDN, no remote script origin was added anywhere.
- `connect-src` — added `asset: http://asset.localhost` (previously only
  `img-src` allowed the asset-protocol origin). PDF.js's `getDocument({url})`
  performs a `fetch()` internally to read the PDF's bytes, which CSP
  governs under `connect-src`, not `img-src` — a JS `fetch()` to the same
  local asset-protocol origin `<img>` tags already loaded from.
- `assetProtocol.scope` — widened from `$APPDATA/attachments/images/**`
  only to also include `$APPDATA/attachments/pdf/**` and
  `$APPDATA/attachments/files/**`.

No `https:`/`http:`/`data:`/`*`/`unsafe-eval` was added anywhere.

## PDF.js Worker Configuration

`src/lib/pdf/pdfWorker.ts` configures the worker via a static
`?url`-suffixed import (Vite bundles the file and gives back its final
local URL). This module itself is **not** imported eagerly — see "Lazy
Loading" below.

## Lazy Loading

`src/lib/pdf/loadPdfjs.ts` wraps a dynamic `import("./pdfWorker")`,
cached after the first call. `usePdfDocument` (below) is the only caller,
and only calls it inside a `useEffect` gated on having a real URL to
load. This was originally added purely for the documented performance
requirement ("use dynamic import for PDF.js where practical" — most pages
never contain a PDF block, so most page loads should never pay for
pdf.js's canvas-rendering code at all) — and turned out to also be
necessary for a second, independent reason discovered while writing
tests: `pdfjs-dist`'s canvas module touches browser-only globals
(`DOMMatrix`) unconditionally at *import* time, which breaks any Vitest/
jsdom test that merely imports the editor schema, even for entirely
unrelated blocks, if pdf.js is imported statically anywhere reachable
from that schema. Verified in the actual `npm run build` output: pdf.js
(`pdfWorker-*.js`, ~432 KB minified) is emitted as its own separate chunk,
not merged into the main bundle.

## PDF Block Architecture

`src/lib/blocks/pdfBlock.tsx` — one file, following the same
`createReactBlockSpec`/`content: "none"` pattern as `imageBlock.tsx`
(Phase 2C1), for the same reason: no inline content means no `contentRef`,
sidestepping the cursor-placement risk category that caused the Phase 2B
callout block to be reverted.

Component structure inside that file: `PdfBlockView` (load-state machine:
idle/loading/loaded/missing/invalid-uri — identical shape to
`ImageBlockView`) → `PdfCard` (card mode) or `PdfEmbeddedViewer`
(embedded mode) depending on `block.props.displayMode`.

**Persisted props** (`propSchema`): `url` (stable attachment URI),
`name`, `caption`, `displayMode` (`"card" | "embedded"`, default
`"card"`), `initialFitMode` (`"width" | "page"`, default `"width"`).
Sanitized at save time by `sanitizePdfBlockProps`
(`src/lib/pageContentCodec.ts`) — an invalid stored `displayMode`/
`initialFitMode` falls back to the safe default rather than being trusted.

**Never persisted**: current page, zoom level, rotation, search query,
password, loading/open state, or any runtime asset URL — all pure React
state local to `PdfEmbeddedViewer`, reset on every fresh mount. Verified
by a dedicated Vitest test asserting the serialized JSON has none of
`currentPage`/`zoom`/`rotation`/`searchQuery` keys.

## Generic File Block Architecture

`src/lib/blocks/genericFileBlock.tsx` — same shape, deliberately smaller:
no embedded viewer, since no preview is offered. Persisted props: `url`,
`name`, `caption`. Card shows icon (a single generic file icon — no
per-format icon set was built, kept to what the task actually required),
original filename, extension label, human-readable size, added date
(from the attachment's `created_at`), caption, and actions
(Open/Reveal/Replace/Remove).

## Slash Menu

New "Files" group (`SLASH_MENU_GROUPS.files`), added to
`src/lib/slashMenuItems.ts`. Unlike the Phase 2C1 "Image" item — which
happens to already exist in BlockNote's own default-item dictionary
because the custom image block's `propSchema` matches what BlockNote's
built-in upload-item generator expects — "PDF" and "File" have no
BlockNote-dictionary equivalent (BlockNote's core has no `pdf` type at
all, and its stock `file` type is a different, unused block type here),
so both are hand-built `DefaultReactSuggestionItem` objects
(`buildFileCommandItems`), appended after the BlockNote-derived items.

- **PDF**: aliases `pdf`, `document`, `belge`, `doküman`.
- **File**: aliases `file`, `attachment`, `dosya`, `ek`.

Both keyboard-navigable (arrow keys, Enter, Escape, typing filters) via
the same `SuggestionMenuController`/`filterSuggestionItems` infrastructure
every other command already uses — no separate menu implementation.
Selecting either inserts an empty block that lands directly on that
block's own "click to upload" placeholder (identical flow to Image),
never opening BlockNote's disabled file panel.

## Picker, Drag-and-Drop, and Clipboard Behavior

- **Picker**: each block's own hidden `<input type="file">`
  (`accept="application/pdf"` for PDF, a fixed extension list for generic
  files), matching the image block's pattern exactly. Cancel closes the
  native picker with no block/metadata/staging-file side effect (a block
  is only ever inserted *after* a successful import).
- **Drag-and-drop**: `BlockNoteEditor.tsx`'s `onDrop` now reads
  `event.dataTransfer.files` as an ordered array (previously: "first
  image file only") and imports every file **sequentially, in drop
  order**, inserting each resulting block immediately after the previous
  one (`importAndInsertFiles`). A failed file is reported to the feedback
  store and skipped — it neither blocks nor corrupts the files around it,
  and drop order is still preserved for the files that succeeded. Mixed
  drops (image + PDF + file together) are supported and order-preserving
  — covered by a dedicated Playwright test.
- **Clipboard paste**: unchanged from Phase 2C1 — image-only. WKWebView's
  `ClipboardEvent.clipboardData.items` reliability for non-image file
  types was not independently re-verified in this phase, and the task
  explicitly permits deferring clipboard support for PDF/generic files
  when it would otherwise require unstable workarounds; this is an
  explicit, documented deferral, not an oversight.

## PDF Loading

`src/lib/pdf/usePdfDocument.ts` owns one PDF.js document session per
resolved attachment URL, shared between card mode (needs only
`numPages`) and embedded mode (also renders pages from the same `doc`)
so a document is opened exactly once regardless of which mode is active.
Cleanup (`task.destroy()`) runs on unmount and on URL change, canceling
any in-flight load.

## Page Navigation

Previous/Next buttons, a direct page-number `<input>` (validated and
clamped via `clampPageNumber` — a pure function, unit-tested), and a
"`/ N`" total-page indicator. Direct input is clamped on blur/Enter; an
out-of-range value like `999` resets the visible input back to the
clamped value even when the clamped target equals the page already
displayed (a real bug found and fixed during Playwright testing — see
`submitPageInput`'s comment in `pdfBlock.tsx`).

## Zoom

`src/lib/pdf/pdfViewerMath.ts` (pure, unit-tested — 21 Vitest tests):
25%–400% bounds (`MIN_ZOOM`/`MAX_ZOOM`), 10-percentage-point steps,
rounded to avoid floating-point drift across repeated clicks. Zoom-in/out
clears the active fit mode (so a manual zoom isn't immediately overridden
by a stale fit-width recompute).

## Fit Modes

`computeFitWidthScale`/`computeFitPageScale` (same module) compute a
scale from the viewer container's real `clientWidth`/`clientHeight` and
the PDF page's own unscaled viewport dimensions (rotation-aware — fit
page recomputes after a rotation). Applied once when a fit mode is
selected (including the `initialFitMode` persisted prop, applied once on
first open), not on every render — no resize-loop risk since it's not
wired to a `ResizeObserver` in this phase (an explicit, small scope
decision: refitting on window/container resize was not required and
was not added, to avoid an under-tested resize-loop risk class).

## Rotation

Session-only (never persisted — see "PDF Block Architecture" above),
`0/90/180/270`, normalized via `normalizeRotation` (handles negative
values and values beyond 360 from repeated clicks). Re-render after
rotation reuses the same page-render pipeline (below), so no separate
rotation-specific rendering path exists to drift out of sync.

## Render Quality and Large PDFs

`src/lib/pdf/usePdfPageRender.ts`: canvas backing-store size scaled by
`devicePixelRatio`, CSS size kept at the logical viewport size (sharp
on high-DPI displays without visually growing the page). Every render
call cancels any prior in-flight render task for the same canvas before
starting a new one (`RenderingCancelledException` from a legitimately
canceled render is explicitly not surfaced as a user-facing error) — a
stale render can never overwrite a newer one, verified structurally (the
effect's cleanup always calls `.cancel()`) rather than by a hard-to-write
timing-dependent test. Only the *current* page is ever rendered in the
main viewer; no PDF causes more than one page's worth of canvas memory
to be held at once outside the thumbnail sidebar.

## Thumbnail Sidebar

`PdfThumbnailSidebar`/`PdfThumbnail` (`pdfBlock.tsx`): each thumbnail is
its own component with its own `IntersectionObserver`, rendering its
small canvas only once it has actually scrolled into view (`rootMargin:
"200px"` for a small lookahead buffer) — opening the sidebar of a
100-page PDF does not render 100 canvases at once. Rendered thumbnails
are cached (`rendered` state) and never re-rendered once shown.

## PDF Search

`src/lib/pdf/usePdfTextSearch.ts`. Text extraction (`page.getTextContent()`
for every page) runs lazily — only once the search panel is actually
opened (`enabled` gate), never on document load — and is cached in
memory for the viewer session; nothing is ever sent anywhere, logged, or
persisted (no search-query prop exists on the block schema at all).
Case-insensitive substring matching, wrapping next/previous navigation,
a per-match snippet (±40 characters of surrounding text). A document
with genuinely no extractable text shows "No searchable text was found
in this PDF." rather than an empty/ambiguous state.

**Visual highlighting deferral**: on-canvas visual highlighting of
matches was not implemented — the task explicitly permits this deferral
in favor of reliable page/snippet-level navigation, which is what's
implemented here (each match records its page number and a text
snippet; selecting a match navigates the viewer to that page). Real
highlighting would require rendering PDF.js's text layer positioned
over the canvas and mapping character offsets to DOM rectangles, a
meaningfully larger and more failure-prone addition than the phase's
remaining scope could safely absorb with full test coverage; deferred
explicitly rather than shipped unreliably.

## PDF Metadata

`usePdfDocument` reads `doc.getMetadata()` for a document title (used
only as a fallback display label — the block's own `name` prop, the
original filename, is preferred). Author/subject/dates are available
from the same `getMetadata()` call but are not currently surfaced in any
UI — the card and toolbar were kept deliberately restrained rather than
adding a metadata panel nothing in the task's UI mockup implied. All
metadata text is rendered as plain React text (never
`dangerouslySetInnerHTML`), so nothing embedded in a PDF's metadata
fields can inject markup.

## Password-Protected PDFs

Implemented via PDF.js's real `onPassword` callback contract
(`PDFDocumentLoadingTask.onPassword`), not a placeholder/unsupported
stub — see `usePdfDocument.ts`. `PdfPasswordPrompt` (`pdfBlock.tsx`)
shows a labeled password `<input type="password">`, Open/Cancel, and an
incorrect-password message distinguishing a fresh prompt from a retry
(`reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD`). The
password value lives only in the prompt component's local `useState`
and is handed directly to PDF.js's own `updatePassword` callback — never
stored in the block's persisted props, never logged, cleared from local
state immediately after each submit attempt, and the whole password flow
is torn down (`task.destroy()`) on cancel or unmount.

**No real encrypted-PDF fixture was created.** Hand-constructing a
correctly RC4/AES-encrypted PDF byte-for-byte for a test fixture is
meaningfully more complex and error-prone than the plain-signature
fixtures built for this phase (`e2e/fixtures/*.pdf`, generated by a
small script and verified against real `pdfjs-dist` text extraction
before being committed — see "PDF Fixtures" below), and a subtly wrong
hand-rolled encrypted fixture risks *asserting* password behavior that
doesn't match how a real encrypted PDF behaves. The password UI/logic
path is implemented for real, but is verified only by code review and
the `onPassword` contract's documented shape — not by an end-to-end
Playwright test against a genuine encrypted document. This is an
explicit, documented gap, not a silent one.

## Unsafe PDF Feature Policy

PDF.js is used purely as a rendering/text-extraction library here — no
embedded-JavaScript execution, no external/launch-action handling, no
form submission, and no print/permission-elevation path is wired up
anywhere in NexaNote's own code. PDF.js's own default configuration
already does not execute embedded JavaScript by default; nothing in this
integration opts into it (`isEvalSupported` is left at its safe default,
and no `pdfjsLib` API for JS execution is ever called).

## Generic File Card

See "Generic File Block Architecture" above. Never shows: absolute path,
SHA-256, UUID, or database ID — only original filename, extension label,
size, added date, and caption.

## Open Externally

See "Rust Commands" above (`open_attachment_external`). UUID-only input,
server-side path resolution and re-validation, macOS `open <path>` via
`std::process::Command`.

## Reveal in Finder

Generalized (not duplicated) from the Phase 2C1 image-only version — see
"Rust Commands" above. Works identically for image, PDF, and generic-file
attachments now, since the resolution logic no longer depends on kind at
all (a stable UUID resolves to a path the same way regardless of what
the attachment actually is).

## Replace Behavior

Identical flow for PDF and generic-file blocks as the existing image
block: the new file is imported completely (through the same unified
pipeline, so it's validated as thoroughly as any fresh import) *before*
the block's `url` prop is updated; the old attachment's physical file
and metadata row are left untouched (eligible for future orphan
cleanup, per the existing deferred-deletion policy — see
[ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) "Orphan
Policy"); block position and caption are preserved (only `url`/`name`
change); a failed replace attempt leaves the block showing its
previous, still-valid content — verified by Playwright tests for both
PDF and generic-file blocks.

## Missing-File Behavior

Same shape as Phase 2C1's image missing-state (`missing`/`invalid-uri`
in the load-state machine): shows the original filename, "PDF
unavailable"/"File unavailable", Replace and Remove actions; Open/Reveal
are not offered (there is nothing to open); metadata is never deleted
automatically; no retry loop.

## Failure Consistency

Every step in the pipeline (picker cancel, byte read, Rust-side
validation, hashing, staging write, finalization, metadata insert, block
insertion, PDF load, password failure) maps to a documented, safe
outcome:

- A cancelled picker or drag with no supported file creates nothing —
  no metadata row, no staging file, no block.
- A Rust-side validation failure (bad signature, oversized, unsupported
  type) creates nothing on disk beyond a staging file that is always
  removed on the failure path (`finalize_into`'s error branches always
  `remove_file` the staging copy).
- A finalize-succeeds-but-metadata-insert-fails failure (the frontend's
  `repository.createAttachment` call throws) leaves the just-written
  physical file in place, unreferenced — deliberately, matching Phase
  2C1's documented policy: it's either a brand-new file no row points to
  yet (harmless, a retry can still dedupe onto it) or an existing
  deduplicated file other rows already depend on (never safe to remove
  here regardless).
- A block-insertion failure cannot occur after a successful import in
  practice (block insertion is a synchronous, local BlockNote transaction
  with no I/O), but if the app were to introduce one, the same
  "leave the file, don't retry-delete" policy would apply.
- Nothing outside `$APPDATA/attachments/**` is ever touched, and no
  *original user source file* (the file the user picked/dropped) is ever
  modified — every write happens only inside NexaNote's own storage tree.

## Deduplication

Unchanged mechanism (SHA-256 content addressing), now shared across all
three kinds via `finalize_into`. Verified with dedicated Rust tests for
both identical-PDF-bytes and identical-generic-file-bytes reuse, and a
Playwright test confirming a byte-identical PDF replace reuses the
existing physical path (via the fake-Tauri-internals fixture's own dedup
simulation, mirroring the real Rust behavior).

## Autosave Behavior

No second persistence system was introduced — PDF/file blocks flow
through the exact same `usePageContentAutosave`/`savePageContent` path
every other block already uses. Verified (Vitest,
`pageContentCodec.test.ts`): the stable attachment URI is what gets
serialized; a runtime resolved asset URL is never present in the
serialized JSON; an invalid stored `displayMode`/`initialFitMode`/`url`
is corrected/sanitized at save time rather than trusted; viewer-only
state (page/zoom/rotation/search query) has no corresponding prop on the
schema at all, so there is structurally nothing for a viewer interaction
to write into page content — confirmed by inspecting `BlockNoteEditor`'s
`onChange` (fires only on real document transactions, e.g.
`insertBlocks`/`updateBlock`/`removeBlocks`, never on `PdfEmbeddedViewer`'s
purely-local `useState` changes for page/zoom/rotation/search).

## Codec Changes

`src/lib/pageContentCodec.ts`: `sanitizeAttachmentBlockProps` (shared by
`image`/`pdf`/`genericFile`) strips any non-`nexanote://attachment/<uuid>`
`url` value at save time; `sanitizePdfBlockProps` additionally
normalizes `displayMode`/`initialFitMode` to a safe known value. Rejected
schemes tested: `http:`, `https:`, `blob:`, `data:`, and a malformed
`nexanote://` URI (non-UUID suffix).

## Plain-Text Extraction

`extractPlainText` (same file): a PDF block contributes
`"[PDF: <name> — <caption>]"` (caption segment omitted when absent); a
generic-file block contributes `"[File: <name> — <caption>]"`. Never
included: the attachment UUID, relative path, SHA-256 hash, resolved
runtime asset URL, or — deliberately — a PDF's own extracted document
text (search-time text extraction is not the same pipeline and never
feeds into `plain_text`; indexing full PDF body text into page search is
explicitly out of scope for this phase, left for whichever future phase
implements global search).

## Performance Safeguards

- Lazy-loaded pdf.js (see "Lazy Loading" above) — most page loads never
  pay for it.
- One PDF.js document session per URL, shared between card and embedded
  modes (no duplicate `getDocument` calls).
- Text extraction only on search-panel open, cached per session.
- Only the current page is canvas-rendered in the main viewer; thumbnails
  render lazily via `IntersectionObserver`, one canvas at a time as they
  scroll into view.
- Every render task is cancellable and is cancelled before a newer one
  starts — no stale-overwrite risk, no unbounded accumulation of pending
  render work.
- No PDF is read fully into React/JS memory a second time after import —
  the viewer talks to PDF.js's own internal document handle, which
  streams/pages its own memory use.

## Accessibility

Every toolbar control has an `aria-label` (page input, zoom in/out, fit
width/page, rotate left/right, thumbnail toggle, search toggle, next/
previous match, password input). Active states use `aria-pressed`
(fit mode, search toggle) or `aria-selected` (thumbnails), never color
alone. The search result count is an `aria-live="polite"` region.
Missing-file states use `role="alert"`. Password errors use `role="alert"`.
Thumbnails are `role="option"` inside a `role="listbox"` sidebar,
keyboard-reachable as ordinary buttons. Reduced motion is respected by
reusing the existing `.nn-spin`/`prefers-reduced-motion` handling already
established in Phase 2C1's CSS.

## Tests

- **Rust** (`src-tauri/src/attachments.rs`): 49 total in the crate (14
  pre-existing image tests + 12 pre-existing Phase A `db.rs` tests + 23
  new for Phase B) covering PDF/generic-file import, signature/size/
  content validation, dangerous-binary rejection, ZIP-entry-based DOCX/
  XLSX/PPTX distinction (implicitly via the shared allow-list path — a
  plain ZIP without those entries stores as `application/zip`), dedup for
  both new kinds, and the new UUID-based path-resolution security model
  (`verify_path_within_root`, `lookup_attachment_relative_path`) including
  traversal rejection and unknown/malformed-UUID handling.
- **Migration** (`src/db/__tests__/migration0004.test.ts`): 12 tests, see
  "Migration" above.
- **Vitest** (`src/lib/pdf/__tests__/pdfViewerMath.test.ts`, 21 tests):
  zoom bounds/drift, rotation normalization/wrapping, fit-width/fit-page
  computation, page-number clamping. (`src/lib/__tests__/pageContentCodec.test.ts`,
  +18 tests): PDF/file block round-trip, remote/blob/data URL rejection,
  displayMode/fitMode sanitization, plain-text format. (`src/components/editor/__tests__/PdfAndFileBlock.test.tsx`,
  8 tests): missing/invalid-uri/idle states for both new blocks, default
  display mode, caption editing — `pdfjs-dist` is mocked at the
  `loadPdfjs` boundary in these tests (see "Lazy Loading" above for why
  it cannot load under jsdom), so genuine PDF rendering/navigation
  behavior is verified by Playwright instead, not duplicated here.
- **Playwright** (`e2e/fileAttachments.spec.ts`, 26 tests, real WebKit):
  slash menu (PDF/File items, keyboard nav, Escape), import + card
  rendering with an explicit no-external-network-request assertion, page
  count display, caption editing, full embedded-viewer interaction (page
  nav including clamped out-of-range input, zoom in/out, fit width/page,
  rotate, thumbnail sidebar + click-to-navigate, search with multi-page
  match navigation, no-searchable-text state, collapse-to-card), replace
  for both PDF and generic files, an invalid-PDF safe-error state, an
  unsupported-generic-file-type safe-error state, and ordered mixed-type
  (image+PDF+file) drag-and-drop. Two pre-existing tests were updated to
  match Phase B's legitimately expanded scope: `e2e/slashMenu.spec.ts`'s
  forbidden-commands list no longer includes "File"/"PDF" (both are now
  real supported commands, mirroring how "Image" was removed from that
  same list in Phase 2C1); `e2e/imageAttachments.spec.ts`'s
  "unsupported file type" drag-drop test now uses a genuinely unsupported
  extension (`.xyz`) instead of `.txt`, since `.txt` is now a
  legitimately supported generic file type.

## PDF Fixtures

`e2e/fixtures/sample.pdf`, `sample-multipage.pdf` (3 pages, each with a
unique searchable string, for page-navigation/search tests), `no-text.pdf`
(a valid page with a genuinely empty content stream, for the
no-searchable-text state), and `invalid.pdf` (deliberately not a real
PDF, for the invalid-PDF error state). All four are small, hand-generated
by a one-off build script (not committed) using only base14 Helvetica
text-showing operators and a real, correctly-offset cross-reference
table — verified to parse and yield the expected extracted text via
`pdfjs-dist`'s Node/legacy build before being committed, not merely
assumed valid. `e2e/fixtures/sample.txt`/`sample.md`/`sample.csv`/
`sample.json` are a few bytes each. No personal documents, large PDFs,
copyrighted material, or real user files were used.

## Runtime Verification

Performed: real `npm run tauri build`; launched the packaged app against
this machine's actual, pre-existing NexaNote database (14 real pages, 1
real Phase 2C1 image attachment); confirmed migration `4_generalize_attachments`
applied cleanly with `PRAGMA integrity_check` returning `ok` and
`PRAGMA foreign_key_check` returning zero rows both before and after;
confirmed the existing image attachment row survived the migration with
every column intact (`kind = 'image'`, real `width`/`height`, `page_count
= NULL`); confirmed no panic/crash and no leftover process after a clean
kill; confirmed via the actual `npm run build` output that the PDF.js
worker and main pdf.js chunk are both emitted as local, separately-
chunked assets (never a remote URL).

**Not performed**: literal mouse-driven interaction with the PDF viewer
inside the real Tauri window (page navigation clicks, zoom clicks, drag-
and-drop of a real file from Finder) — consistent with every prior phase
of this project, this sandboxed environment has no reliable way to
synthesize real GUI input into a WKWebView (no Screen Recording
permission; AppleScript-driven synthetic input was previously found
unreliable). The 26 new Playwright tests (real WebKit, real DOM events,
real `pdfjs-dist` execution) and 23 new Rust unit tests are the actual
verified evidence for viewer/import behavior — not a substitute claimed
as equivalent to manual testing, but the strongest evidence this
environment can produce.

## Known Limitations

- No real encrypted-PDF fixture; password UI/logic is implemented and
  code-reviewed but not end-to-end tested against a genuine encrypted
  document (see "Password-Protected PDFs" above).
- No visual on-canvas search-match highlighting (page/snippet-level
  navigation only — see "PDF Search" above).
- No PDF/generic-file clipboard paste (image paste only — see "Picker,
  Drag-and-Drop, and Clipboard Behavior" above).
- `page_count` is a reserved, currently-always-`NULL` column — no backfill
  path exists yet (a future phase could add one via the already-open
  PDF.js document once the viewer has loaded it once, without needing any
  new Rust/migration work).
- Standard PDF fonts/CJK CMaps are not bundled from `pdfjs-dist`'s
  `standard_fonts`/`cmaps` directories (present in the installed package,
  but wiring them into the Vite/Tauri static-asset pipeline was judged
  out of proportion for this phase). Effect is purely cosmetic — text
  extraction and rendering both work correctly using PDF.js's built-in
  fallback font metrics; no network request is attempted either way, so
  offline behavior is unaffected. A future phase could copy those
  directories into `public/pdfjs/` and set `standardFontDataUrl`/
  `cMapUrl` if higher-fidelity font metrics for non-embedded-font PDFs
  become a priority.
- No `ResizeObserver`-driven refit — a fit-width/fit-page selection is
  applied once, not continuously re-applied as the block's container is
  resized (e.g. toggling the page-width mode after opening a PDF).

## Explicit Post-Phase-B Deferral

Everything this document does not claim to implement — PDF annotation/
form/signing/editing/page-deletion/rearrangement/merging/compression,
audio, video, remote media/URLs, web embeds, camera capture, OCR, cloud
sync, AI, global workspace search, mentions/backlinks/graph view, database
tables, kanban, calendar, authentication, collaboration, attachment
encryption — remains entirely out of scope for Phase B and was not
started. Global search indexing of PDF body text (mentioned above under
"Plain-Text Extraction") is specifically left for whichever future phase
implements workspace-wide search, not assumed to be part of it
automatically.

**Page version history and backups were subsequently implemented in
Phase C** — see [VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md)
and [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). A page version
snapshots the same stable `nexanote://attachment/<uuid>` PDF-block
reference this document's blocks always use — never PDF bytes or extracted
text — and a `.nexabackup` archive includes full PDF file bytes (see
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#attachment-backup)).
