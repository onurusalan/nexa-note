# NexaNote — Attachment Architecture (Phase 2C1)

Local image attachment storage: import pipeline, on-disk layout,
deduplication, the stable attachment URI stored in page content, runtime
URL resolution, and the security model. See docs/EDITOR_ARCHITECTURE.md
for the BlockNote image block itself; this document covers everything
behind it. Phase 2C1 scope is images only — no PDF, generic files, audio,
or video (see "Explicitly Deferred to Phase 2C2" at the end).

**Phase A note**: `AttachmentRepository.createAttachment` remains a single
`INSERT` statement, unaffected by Phase A's transactional hardening (see
[PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md)) — that phase's
Rust transactional connection only covers `createPage`/`restorePage`,
the two operations that write more than one row atomically. A lone
statement is already atomic on whichever connection it lands on.

**Phase B note**: the design described in this document — stable
`nexanote://attachment/<uuid>` references, hash-sharded storage,
staging-then-finalize writes, SHA-256 dedup, Rust-side filesystem
authority — was generalized, not replaced, to also cover PDFs and
generic files. The `attachments` table gained a `kind` column
(migration `0004_generalize_attachments`) and nullable `width`/`height`/
`page_count`; `import_attachment_from_bytes` now sniffs and validates
all three kinds; `reveal_attachment_in_finder` now takes a stable
attachment UUID instead of a relative path, and a new
`open_attachment_external` command was added using the identical
resolution model. See [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) for
everything Phase B added; this document's image-specific content (size/
dimension limits, the image MIME allow-list, the image block itself)
remains accurate and unchanged.

## Official APIs Verified Before Implementation

- **BlockNote 0.51.4** (`@blocknote/core`/`react`/`shadcn`, unchanged
  versions from Phase 2A/2B): `useCreateBlockNote`'s `uploadFile`/
  `resolveFileUrl` options and `createReactBlockSpec` were re-read from
  the installed package's own `.d.ts` files (not assumed from memory) —
  see "BlockNote Image Schema" below for why they ended up unused.
  BlockNote's own stock `image` block (`defaultBlockSpecs.image`,
  `@blocknote/react`'s `ImageBlock`/`ImagePreview`/`useResolveUrl`) was
  read in full; its `<img>` has no `onError` handling, which is why
  Phase 2C1 uses a custom block instead — see "BlockNote Image Schema".
- **Tauri 2 asset protocol**: `security.assetProtocol.enable`/`.scope`
  in `tauri.conf.json`, confirmed against the installed
  `@tauri-apps/cli`'s own `config.schema.json` (not external docs), and
  requires the `protocol-asset` Cargo feature on the `tauri` crate
  (learned by hitting the real build-time error and fixing it, not
  assumed).
- **Tauri `convertFileSrc`**: `@tauri-apps/api/core`, confirmed it calls
  `window.__TAURI_INTERNALS__.convertFileSrc` directly (read from the
  installed package's own `core.js`).
- **Tauri capability scopes**: confirmed the actual permission identifier
  set via the installed `desktop-schema.json` (e.g. `dialog:allow-open`
  exists) — moot in the end, see "Filesystem Access Model" below for why
  no dialog plugin was needed.
- **Tauri dialog plugin**: evaluated (`@tauri-apps/plugin-dialog` was
  installed, then removed) — see "Filesystem Access Model".
- **Tauri opener plugin**: evaluated for "reveal in Finder"; not used —
  see "Reveal in Finder" below for the chosen alternative and why.
- **Tauri filesystem plugin**: never installed. See "Filesystem Access
  Model".

## Dependencies Installed

| Package | Side | Use | License |
|---|---|---|---|
| `image` (`0.25`, default-features disabled, `png`/`jpeg`/`gif`/`webp` only) | Rust | Real content-based image validation/decoding, dimension extraction | MIT/Apache-2.0 |
| `sha2` (`0.10`) | Rust | SHA-256 hashing for deduplication | MIT/Apache-2.0 |
| `uuid` (`1`, `v4` feature) | Rust | Random staging filenames | MIT/Apache-2.0 |
| `@tauri-apps/plugin-dialog` | JS | Installed, then **removed** — see below | — |

No new BlockNote package, no XL/AI/commercial package, no HTTP client, no
image-encoding-to-remote-service package.

**`@tauri-apps/plugin-dialog` was installed and then removed.** Initial
design used it for a native "Open File" dialog. While verifying the
actual upload-flow API surface, `@blocknote/react`'s `UploadTab` source
was read directly and found to already use a plain HTML `<input
type="file">` (via `Components.FilePanel.FileInput`) — which WKWebView
delegates to the real native macOS Open panel, giving an equivalent
native picker experience with **zero** additional Tauri capability
surface. The dialog plugin (and its `dialog:allow-open` permission) was
removed as unnecessary once this was confirmed — see "Filesystem Access
Model".

## Filesystem Access Model

The frontend has **zero** `fs:*` or `dialog:*` capability grant for
attachments. Every import source — the image block's own file input,
drag-and-drop, clipboard paste — delivers a standard browser `File`/
`Blob` object; the frontend reads its bytes with `File.arrayBuffer()`
(a Web API, not a Tauri permission) and sends the raw bytes over IPC to a
single Rust command, `import_attachment_from_bytes`
(`src-tauri/src/attachments.rs`). That command is a plain
`#[tauri::command]` function — not gated by the ACL permission system the
way JS-invoked *plugin* calls are — and does all filesystem I/O itself,
with the same trust level as the rest of the compiled application. This
is the smallest-privilege design considered:

- **Rejected**: granting `fs:*` scope over the user's home/Desktop/
  Documents/Downloads so the frontend could read a dialog-picked file
  directly — far broader than needed.
- **Rejected**: a Rust command taking a frontend-supplied absolute source
  path — would require trusting a path crossing the JS/Rust boundary
  (explicitly disallowed by the task) and add complexity for no benefit
  once the file-input-delivers-bytes-directly approach was confirmed to
  work.
- **Chosen**: bytes-only IPC into one Rust command that does its own
  validation, hashing, and storage. No source-path capability of any kind
  is needed on the frontend.

`capabilities/default.json` gained no new permission for attachments —
`sql:default`/`sql:allow-execute`/`opener:default`/`core:default` (all
pre-existing) are unchanged.

## Import Pipeline

One Rust function, `store_image_bytes_in` (unit-tested independently of
Tauri — see "Testing Strategy"), used by the single `#[tauri::command]`
entry point `import_attachment_from_bytes`:

1. Reject empty input.
2. Reject input over 25 MB (before any decode work).
3. `image::guess_format` — a real content-based format sniff (magic
   bytes), not the caller-supplied filename or MIME type.
4. `image::load_from_memory_with_format` — a **full decode**, not just a
   magic-number check, confirming the bytes are a genuinely valid,
   renderable image and yielding real width/height.
5. Reject `width == 0 || height == 0`, `width/height > 20,000`, or
   `width × height > 100,000,000` (a bound independent of either
   dimension alone).
6. SHA-256 of the exact bytes.
7. Write to a randomly-named staging file
   (`attachments/images/staging/<uuid>.tmp`).
8. `fs::rename` (atomic on the same filesystem) into the final
   hash-sharded path — **unless** that path already exists (identical
   bytes already stored), in which case the staging copy is discarded
   instead of overwriting.
9. Return the relative path + metadata to the frontend, which calls
   `AttachmentRepository.createAttachment` (SQLite insert, through the
   existing `CallQueue`-protected `TauriSqlDriver` — no new direct SQL
   connection) and constructs a stable `nexanote://attachment/<id>` URI.

The same Rust command, and the same frontend `importAttachmentFile`
function (`src/lib/attachments/attachmentService.ts`), is used by the
image block's own upload UI, drag-and-drop, and clipboard paste — one
unified pipeline, not three.

## Storage Directory

```
<app data dir>/attachments/images/
├── staging/                 # random-named in-progress writes
└── <hash[0:2]>/<hash[2:4]>/<sha256>.<ext>
```

- The database stores only `attachments/images/<hash[0:2]>/<hash[2:4]>/
  <sha256>.<ext>` — a path relative to the app data directory, never an
  absolute filesystem path.
- The on-disk filename is derived entirely from the content hash — never
  the original filename, never a page id or title.
- `ext` is one of `png`/`jpg`/`gif`/`webp`, chosen from the *decoded*
  format, not the original filename's extension.
- Hash-prefix sharding (two levels, 2 hex chars each) keeps any one
  directory from growing unbounded.

This differs from the two-character-UUID-prefix sketch in the original
Step 1 planning doc (see the "Attachment Directory Structure" section
below, updated for Phase 2C1) — UUID-based naming was fine for a design
that never needed deduplication; Phase 2C1 explicitly requires hash-based
dedup, so the physical filename had to become hash-based instead. The
UUID lives only in the `attachments.id` database column, not on disk.

## Deduplication

`attachments.relative_path` is derived purely from content hash, so
identical bytes always produce the identical relative path — deduplication
falls out of the storage scheme itself, with no separate blob/reference
table. Each import still gets its own `attachments` row (own UUID, own
`page_id`, own `original_name`, own timestamps) — multiple rows,
possibly across different pages, can reference the same physical file.
This was chosen over a two-table design (a `blobs` table by hash + an
`attachments` table of references) because the single-table version gives
the same practical outcome (no duplicate bytes on disk, stable per-block
identity) with less schema/query complexity — documented here as the
deliberate simpler choice, not an oversight.

Physical files are **never deleted** in Phase 2C1 — removing a block or
replacing an image only ever affects the database row, never the file on
disk (see "Orphan Policy").

## Attachment URI

Stored in an image block's `url` prop (and nowhere else):

```
nexanote://attachment/<uuid>
```

`src/lib/attachmentUri.ts`: `createAttachmentUri`/`parseAttachmentUri`/
`isAttachmentUri`. Strict parsing — rejects extra path segments, query
strings, fragments, and non-UUID content. The UUID is the *only*
information the URI carries; the actual relative path is looked up
through `AttachmentRepository.getAttachmentById`, never derived from the
URI text itself, so the URI is structurally incapable of pointing at an
arbitrary filesystem location.

**Never stored in page content JSON**: absolute paths, `asset:`/
`http://asset.localhost` URLs, `blob:`/`data:`/`file:` URLs. Enforced at
the codec's serialization boundary (`sanitizeImageBlockProps` in
`src/lib/pageContentCodec.ts`) — any `image.props.url` that isn't a valid
`nexanote://attachment/<uuid>` (or empty) is reset to empty at save time,
regardless of how it got there.

## Runtime URL Resolution

`src/lib/attachmentResolver.ts`'s `resolveAttachmentDisplayUrl(relativePath)`:
joins the app data directory (`@tauri-apps/api/path`'s `appDataDir()` +
`join()`, resolved fresh every call) with the relative path, then
`convertFileSrc()`s it into an asset-protocol URL. This resolved URL is
held only in React component state (`ImageBlockView`'s `displayUrl`) —
never written back into the BlockNote document, never persisted anywhere.

**Asset protocol scope** (`tauri.conf.json`):
```json
"assetProtocol": { "enable": true, "scope": ["$APPDATA/attachments/images/**"] }
```
Scoped to exactly the images subtree — not the whole app data directory
(which also holds `nexanote.db`).

**CSP** (previously `null` — no CSP existed before Phase 2C1):
```
default-src 'self'; img-src 'self' asset: http://asset.localhost; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ipc: http://ipc.localhost
```
`img-src` allows only `self` and the Tauri asset-protocol origins — no
general `https:`/`http:` remote image source. Verified the app still
starts, renders, and functions correctly with this CSP active (real
`tauri build` + launch — see "Real Runtime Verification Performed").

**Missing-file detection** is deliberately *not* a proactive existence
check (which would need yet another Rust command). `ImageBlockView`
renders the resolved URL in a normal `<img>` and reacts to its `onError`
event — the browser's own load failure is the signal, simpler and
equally reliable.

## BlockNote Image Schema

A **custom** block (`src/lib/blocks/imageBlock.tsx`, `createReactBlockSpec`,
official API), not BlockNote's own stock `image` block. Reason: BlockNote
0.51.4's stock `ImagePreview` renders a bare `<img>` with no `onError`
handler and no Replace/Remove affordance for a load failure — reading its
source directly confirmed this gap, which the task explicitly requires
closing (see "Missing or Moved Attachment"). `content: "none"` (no inline
text) means the block needs no `contentRef` at all, avoiding the exact
category of cursor-placement defect that caused the Phase 2B callout
block to be reverted.

Props: `url` (the attachment URI or empty), `name` (original filename,
alt text), `caption`, `previewWidth` (number), `textAlignment`
(`left`/`center`/`right`).

Because the block is fully custom, `editor.uploadFile`/`resolveFileUrl`
(the options BlockNote's *stock* image block would use) are not wired at
all — the custom block calls `importAttachmentFile`/
`resolveAttachmentDisplayUrl` directly. BlockNote's default `FilePanel`
(with its URL-embed tab) is disabled entirely (`filePanel={false}` on
`<BlockNoteView>`) — there is no URL-insertion path anywhere in Phase
2C1.

## Slash-Menu Image Command

Added to a new **Media** group (alongside Basic/Structure/Technical from
Phase 2B). Built on BlockNote's own generated "Image" item
(`getDefaultReactSlashMenuItems`, already present because `image` is in
the schema), with one change: `onItemClick` is replaced to just insert
the block (the default implementation also tries to open BlockNote's file
panel, which is disabled — see above) — the user lands on the block's own
"Click to upload an image" placeholder. Aliases: `image`, `imageUpload`
(BlockNote's own dictionary) plus `picture`/`photo`/`resim`/`fotoğraf`
(Phase 2C1 additions — invisible search aliases, not displayed labels, so
this doesn't create a half-translated UI — see docs/EDITOR_ARCHITECTURE.md
"Slash-Menu Language Policy").

## Drag-and-Drop

Handled at the `<BlockNoteView onDrop>` level (`BlockNoteEditor.tsx`), not
inside the image block. **Policy: only the first image file in a
multi-file drop is imported** (chosen over "insert all images in order"
for simplicity within this phase's scope; documented here as the
deliberate choice). `event.preventDefault()` is called as soon as an
image file is identified in `event.dataTransfer.files` — this is what
stops WKWebView's default behavior of navigating to the dropped file. A
drop containing no image file is left alone (falls through to BlockNote's
own block-reorder drag handling). The imported image is inserted as a new
block after the block under the current cursor position (not precisely at
the drop pixel position — BlockNote doesn't expose drop-position
block-targeting at this level; documented as a known simplification).

## Clipboard Paste

Handled at the `<BlockNoteView onPaste>` level, mirroring drag-and-drop:
scans `event.clipboardData.items` for the first `kind: "file"` item whose
type starts with `image/`, calls `preventDefault()` and imports it,
otherwise lets normal text/HTML paste proceed untouched. Pasted HTML
containing a remote `<img src="https://...">` is never fetched — only
actual clipboard **file** items (e.g. a real screenshot, or an image
copied from an image editor) are treated as an image import; pasted HTML
markup is handled by BlockNote's own existing paste logic exactly as
before, unaffected by this addition.

## Image Caption, Resize, Alignment

- **Caption**: a plain `<input>` inside the image block, `onBlur` (not
  every keystroke) calls `editor.updateBlock` — one write per edit
  session, not one per character. Stored in `props.caption`; included in
  plain-text extraction (see below); empty caption is valid and produces
  no plain text.
- **Resize**: three preset width buttons (320/640/960px) rather than a
  freeform drag handle — a deliberate scope reduction given this phase's
  time budget, documented honestly rather than shipped as a fragile
  drag-to-resize implementation. `max-width: 100%` on the `<img>` ensures
  the rendered width is always clamped to the container regardless of the
  stored `previewWidth`, satisfying "prevent width larger than the editor
  container"; aspect ratio is preserved automatically (only width is set,
  height is `auto` via the image's natural aspect ratio).
- **Alignment**: three buttons (left/center/right) setting
  `props.textAlignment`, applied via the block wrapper's `justify-content`.

All three persist through the same `props` object → `editor.updateBlock`
→ existing autosave path (see "Autosave Integration") → `content_json` →
reload.

## Replace Image

Reuses the same "Click to upload"/file-input flow as initial upload, but
calls `updateProps({ url: newUri, name: newFile.name })` on the
**existing** block instead of inserting a new one — block id, position,
caption, alignment, and `previewWidth` are all untouched. The old
attachment's physical file is never deleted (see "Orphan Policy"); if the
new import fails, the `catch` block in `ImageBlockView.handleFileSelected`
leaves the block's `props.url` unchanged, so the old image remains
visible.

## Reveal in Finder

A `reveal_attachment_in_finder(relative_path)` Rust command
(`src-tauri/src/attachments.rs`). Chosen over the pre-existing
`tauri-plugin-opener`'s generic "open path" JS API specifically because
this needs Finder's "reveal and select" behavior (`open -R`), not "open
the file with its default app" — a different, narrower operation not
exposed by the opener plugin's own commands. Implementation:
`std::process::Command::new("open").arg("-R").arg(path)` — a single fixed
macOS command with a validated, sandboxed-to-the-attachments-directory
argument, not general shell access; the path is independently
canonicalized and prefix-checked against the attachments root inside the
Rust command itself (defense in depth beyond the frontend's own
contract of only ever passing a repository-resolved `relative_path`, never
one parsed out of page content JSON). Disabled/hidden in the UI once a
file is confirmed missing (no point offering to reveal something that
isn't there).

## Missing or Moved Attachment

`ImageBlockView`'s `state` machine: `idle` (no url yet) → `loading` →
`loaded` | `missing` | `invalid-uri`. On `missing`/`invalid-uri`: a
`role="alert"` placeholder showing the original filename (safe — no path,
no hash, no UUID displayed) with **Replace** and **Remove** actions; no
Finder-reveal action. The attachment row and its `url` prop are left
completely untouched by simply *viewing* a missing image — nothing is
auto-repaired, nothing is retried in a loop (resolution runs once per
`url` change, guarded by a request-id ref against stale async responses,
not on a timer). A malformed `nexanote://` URI in stored content (Zod
already validates the general shape; a truncated/garbled UUID specifically
lands in `invalid-uri`) renders the same safe placeholder rather than
attempting any path resolution.

## Import Failure and Rollback

- **File reading / type validation / dimension validation / hashing /
  staging write / final rename** (all inside `store_image_bytes_in`): any
  failure returns an error *before* any database row exists — nothing to
  roll back except a possible orphaned staging file, which is removed
  inline at each failure point.
- **Database insert failure** (after a successful Rust-side write): the
  physical file is deliberately left in place — see
  `attachmentService.ts`'s `importAttachmentFile` catch block. It's either
  a brand-new hash-named file with no row referencing it yet (harmless; a
  retry could still reference it and no cleanup logic exists to
  accidentally delete a file another attachment might come to depend on)
  or an existing deduplicated file other rows already depend on (never
  safe to remove). No automatic cleanup runs.
- **Block insertion failure**: not applicable in the current flow — the
  attachment row is only ever created *and then* the block's `props.url`
  is updated synchronously in the same `handleFileSelected`/
  `importDroppedOrPastedImage` call; if the block update itself somehow
  threw, the attachment row would simply remain valid and unreferenced by
  any block, which is the same "eligible for future cleanup, not touched
  now" state as any other unreferenced row.

## Orphan Policy

**No automatic physical deletion in Phase 2C1.** Removing an image block
does not delete its file; replacing an image does not delete the old
file; a page moved to Trash (and restored) keeps its `attachments` rows
fully intact (`ON DELETE CASCADE` on `page_id` only fires if a `pages`
row is hard-deleted, which nothing in NexaNote does yet — Trash is a
soft-delete flag, never triggers this). `attachments.detached_at` exists
in the schema for a future phase to mark rows as candidates once a real
"this block was removed" signal is threaded through, but nothing writes
to it in Phase 2C1, and no startup/background cleanup routine exists. A
future garbage-collection phase would need a grace period, a full
workspace content scan (to confirm a hash-path is truly unreferenced by
any page's current JSON, not just missing a `detached_at`), and ideally a
backup/recoverability check before deleting anything — explicitly out of
scope here.

## Plain-Text Extraction (Images)

`extractPlainText` (`src/lib/pageContentCodec.ts`): an image block
contributes its `caption` when non-empty, and nothing else — never the
attachment UUID, relative path, hash, or resolved asset URL. An
uncaptioned image contributes no plain text at all (not even a
placeholder string), matching how every other content-less block already
behaves.

## Codec Validation Summary

- `image.props.url`: empty, or a valid `nexanote://attachment/<uuid>` —
  everything else (http/https/file/data/blob/javascript, malformed URIs)
  is reset to empty at save time (see "Attachment URI" above).
- Caption/`previewWidth`/`textAlignment`: no dedicated Zod schema beyond
  the existing generic structural block-array validation
  (`storedBlocksSchema` in `src/domain/pageContent.ts`) — consistent with
  every other block type's props, which are not individually re-validated
  per-field (see docs/EDITOR_ARCHITECTURE.md "Stored Content Format" for
  why: BlockNote's own editor construction is the final authority on
  per-block-type prop shape).
- Corrupt/unsupported image content at *read* time uses the same
  pre-existing corrupt-content safety path as every other block type
  (`InvalidContentError`, content never auto-overwritten) — no
  image-specific read-time recovery logic was added.

## Autosave Integration

No changes to `src/lib/autosaveController.ts` or
`src/hooks/usePageContentAutosave.ts` — image blocks flow through the
exact same `onChange` → debounce → `savePageContent` path as every other
block. Verified specifically for images: inserting, captioning, resizing,
realigning, replacing, and removing an image block all reach a
`role="status"` text of "Saved" (Playwright), and the serialized
`content_json` only ever contains the `nexanote://attachment/<uuid>` URI
— never a `blob:`/`asset:` URL (verified directly in
`pageContentCodec.test.ts`).

## Testing Strategy

- **Rust unit tests** (`src-tauri/src/attachments.rs`, `#[cfg(test)]`):
  the core `store_image_bytes_in` function takes a plain `&Path` for its
  images root rather than an `AppHandle`, specifically so it's testable
  against a real temp directory with no Tauri mocking at all. 14 tests:
  PNG/JPEG/GIF/WebP import (real encode via the `image` crate, real
  decode/validate), empty-file rejection, oversized-file rejection,
  non-image-content rejection regardless of claimed filename, a
  truncated-but-magic-number-valid PNG rejection, real SHA-256
  correctness, hash-sharded path shape, original-filename-never-in-path,
  original-filename-preserved-as-metadata, byte-identical dedup (same
  path, empty staging dir afterward), unrelated files in the same root
  left untouched, and different images producing different paths.
- **Vitest**: attachment URI (21 tests — creation, parsing, all the
  rejected-scheme/traversal/malformed cases), attachment repository (10
  — create/get/list, Trash survival, cross-page dedup, absolute-path and
  traversal rejection, reinitialization), codec (16 new — round-trip of
  url/caption/width/alignment, remote/data/file/malformed URL rejection,
  plain-text inclusion/exclusion, no-runtime-URL-in-storage), and a
  dedicated `ImageBlock.test.tsx` (7 — loaded/missing/idle rendering,
  caption-on-blur, resize/alignment button behavior, remove) using
  `vi.mock` for `@tauri-apps/api/path`/`core` so these run under jsdom
  with no real Tauri runtime.
- **Playwright** (`e2e/imageAttachments.spec.ts`, 9 tests): a **test-only**
  simulation of `window.__TAURI_INTERNALS__`
  (`e2e/fixtures/fakeTauriInternals.ts`) implements the same *logic* as
  the real Rust command using real Web APIs (`crypto.subtle.digest` for
  SHA-256, an `Image` element for real dimension decoding, magic-byte
  sniffing for format detection) — so these tests exercise genuine
  content validation, not a rubber-stamp mock, while running in a plain
  browser (no Tauri window exists under Playwright — see
  docs/TESTING_STRATEGY.md "Browser-Level Test Strategy"). Covers: slash
  menu Media/Image group and content, keyboard insertion, real file-input
  import with a real fixture PNG and a network-request assertion (zero
  external requests), caption editing, resize/alignment controls,
  replace (position preserved, dedup path reused), drag-and-drop,
  clipboard paste (exactly one insert), and unsupported-file drop
  rejection (no broken block left behind). One pre-existing Phase 2B test
  (`slashMenu.spec.ts`) was updated: "Image" was in that test's forbidden
  list when media blocks didn't exist yet — now correctly removed from
  the forbidden set, with Video/Audio/File/Table remaining forbidden.

## Real Runtime Verification Performed

Built the release `.app`/`.dmg` via `tauri build` and launched it: no
panics, no errors in the system log, `PRAGMA integrity_check` = `ok`.
Migration `0003_attachments` applied cleanly to the **existing** real user
database (which already had pages/content from Phase 1/2A/2B) — confirmed
via `schema_migrations`. Used the accessibility tree (System Events, the
same approach used in Phase 2A/2B's own runtime verification) to click
"New page" in the real running app and confirmed a new page + its editor
rendered with no errors, and the new page appeared in the real database.
Clean quit (AppleScript `quit`, not `pkill`, for reliable WAL
checkpointing).

**Not performed**: literal mouse-driven file-picker interaction or a
real drag-and-drop/paste gesture in the native window. As in Phase 2B,
this sandboxed environment has no Screen Recording permission
(`screencapture` fails) and AppleScript-driven synthetic keystroke/file
delivery into a WKWebView could not be established as reliable. The
Playwright suite (real WebKit, real React/BlockNote code, a
logic-equivalent IPC simulation) and the Rust unit tests (real file
I/O, real image codec) are the verified evidence for the import pipeline
actually working — not a substitute claim of native GUI verification that
did not happen.

## Known Limitations

- Resize is preset-width buttons, not a freeform drag handle.
- Drag-and-drop image placement is "near the cursor block", not exactly
  at the pixel drop position.
- Multi-file drop imports only the first image.
- No orphan/garbage collection of physical files (deliberately deferred).
- `detached_at` exists in the schema but nothing writes to it yet.
- The `<img>`'s `onError` is the only missing-file signal — there is no
  separate proactive existence check, so a file removed *after* a
  successful render is only detected the next time the block re-resolves
  (e.g. on reload), not live.

## Explicitly Deferred to Phase 2C2

**Superseded by Phase B**: PDF import/viewing/text-extraction and generic
file blocks (txt/md/csv/json/zip/docx/xlsx/pptx) are no longer deferred —
see [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md).

**Superseded**: audio is no longer deferred — a fourth attachment kind
(`kind = 'audio'`, migration `0006_audio_attachments`) reuses this exact
hash-sharded/deduplicated/staged-then-finalized pipeline unchanged in
shape, at `attachments/audio/<hash[0:2]>/<hash[2:4]>/<hash>.<wav|m4a>` —
see [AUDIO_NOTES_ARCHITECTURE.md](AUDIO_NOTES_ARCHITECTURE.md).

Still deferred: video, remote image/URL insertion, remote embeds, image
editing/cropping/filters, HEIC/SVG/TIFF/BMP/ICO support, attachment
encryption/compression, thumbnail generation, automatic orphan cleanup.

**Superseded by Phase C**: page version history is no longer deferred — see
[VERSION_HISTORY_ARCHITECTURE.md](VERSION_HISTORY_ARCHITECTURE.md). Note
that version history captures a page's *title+content JSON* (including the
stable `nexanote://attachment/<uuid>` references it contains), never
attachment bytes themselves — restoring an old version can reference an
attachment that has since been replaced/detached, in which case it renders
the existing "missing file" state this document already covers, not a
special version-history-specific error path. Verified local backups
(`.nexabackup`, also Phase C) *do* include full attachment bytes — see
[BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#attachment-backup).
