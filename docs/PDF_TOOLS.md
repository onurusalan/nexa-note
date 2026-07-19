# NexaNote PDF Tools

## PDF Merge — Implemented

`/document-tools/pdf-merge`. Combines 2+ PDFs (in user-chosen order)
into one, via `src-tauri/src/document_tools/merge.rs`'s `pdf_merge`
command.

### Dependency: `lopdf`

Added this session. `lopdf = "0.44.0"`, **MIT** license, pure Rust (no
system PDF library, no external process — real requirements for an
offline-only app). Actively maintained (frequent releases; 0.44.0 is
current as of this session). Chosen over `printpdf` (evaluated and
rejected — see below) and over any `pdfium`/`mupdf`-binding approach
(both require a prebuilt external rendering binary or GPL-licensed
code, neither acceptable for this project's "no external process"/
license requirements).

**`printpdf` was evaluated and removed**: `cargo add printpdf` pulled
in a surprising amount of transitive weight for what should be a
simple "combine PDF page trees" operation — `azul-layout`, `taffy`,
`hyphenation`, `rust-fontconfig`, and more (dozens of new crates), all
there to support printpdf's optional page-layout/typesetting features
this app has no use for. Removed in favor of building directly on
`lopdf` (already needed for merge) for any future PDF-*writing* need
(e.g. Images-to-PDF), at the cost of more manual object-construction
code — a deliberate trade-off toward a smaller dependency footprint.

### How Merging Works

Based on `lopdf`'s own official `examples/merge.rs` pattern
(object renumbering across documents, then combining each input's
`Catalog`/`Pages` tree into one), simplified: no bookmark/outline layer,
since NexaNote's merge has no per-input label to build a table of
contents from. See `merge_documents` in `merge.rs`.

### Validation

Every input PDF is checked, before merging begins:

- **Signature**: must start with `%PDF-` (never trusted from the file
  extension alone).
- **Size**: rejected above 150 MB (`MAX_PDF_SIZE_BYTES`, the same
  ceiling already used for PDF attachments) per file, and 400 MB
  (`MAX_TOTAL_INPUT_BYTES`) combined.
- **Parseable**: `lopdf::Document::load_mem` must succeed.
- **Not encrypted**: checked via `lopdf::Document::load_metadata_mem`'s
  own `encrypted` flag (a cheap read that doesn't build the full page
  tree) *before* the more expensive full parse.
- **At least 2 inputs, at most 100** (`MAX_INPUT_COUNT`).

### Encrypted PDFs

**Refused, not silently corrupted or misreported as invalid.** An
encrypted input produces a distinct `encrypted_pdf_not_supported` error
— the UI shows *"This PDF is password-protected and can't be processed
yet,"* never *"invalid PDF."* Password support is deliberately not
implemented this slice (`lopdf` does support authenticated decryption,
but doing this correctly — collecting a password, distinguishing owner
vs. user passwords, handling wrong-password retries — is a real,
separate feature, not a one-line addition).

### Per-File Info Before Merging

`pdf_quick_info` (`src-tauri/src/document_tools/mod.rs`) reads page
count + encryption status via `load_metadata_mem` alone — this is
**shared plumbing**, not merge-specific: the file-summary list ("2.2
Merge flow" in the originating directive explicitly requires filename/
size/page count/encryption status per selected file) needed *some*
real per-file inspection before the fuller PDF metadata inspector tool
exists as its own slice; this same command will be reused, not
duplicated, when that tool is built.

### UI

`PdfMergeView.tsx`: select 2+ PDFs (native multi-select file input),
each shown with real filename/size/page count/encryption status;
reorder via **Move up**/**Move down** (keyboard-accessible — chosen
over raw HTML5 drag-and-drop, which has materially worse keyboard/
screen-reader support without extra work this slice didn't scope in);
remove any file; add more; a plain-text output filename; **Merge
PDFs** (disabled while any selected file is encrypted or fewer than 2
files are selected); real progress (`ConversionProgress`); on success,
real **Open**/**Reveal in Finder**/**Start another operation**
(`OutputActions`).

### Testing

- **Rust** (`src-tauri/src/document_tools/merge.rs` +
  `mod.rs`, 14 tests): merging 2 and 3 real generated PDFs preserving
  total page count; the merged document reopens as a valid PDF;
  rejecting empty/invalid bytes; `pdf_quick_info` reporting a real page
  count; encryption detection on a plain (non-encrypted) PDF;
  filename sanitization (empty input, missing extension, path
  separators stripped so a `..`-containing hint can never escape its
  job directory).
- **Playwright** (`e2e/documentToolsPdfMerge.spec.ts`, WebKit, 5 tests):
  Document Tools home shows Merge PDFs as real and every other tool as
  "Coming soon"; selecting two real fixture PDFs, reordering them, and
  merging succeeds with real Open/Reveal actions shown; removing a
  selected file and the Merge button disabling below 2 files; an
  invalid file surfaces a real inline error instead of a silent
  failure or crash; a real network-request audit (zero external
  requests during selection + merge).

### Known Gaps

- No password/decryption support (see "Encrypted PDFs" above).
- No native save-file dialog — output always lands in
  `document_tools_output` (see
  [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md)); a
  future slice could add `tauri-plugin-dialog` for a real "Save As"
  destination picker if that's judged worth the added capability.
- No cancellation — a single merge IPC call is fast enough (tiny to
  moderate PDFs) that no real cancellation hook exists yet; a future,
  slower operation (e.g. PDF-to-Images across hundreds of pages) is
  where real mid-operation cancellation will first be needed.

## PDF Split and Page Extraction — Implemented

`/document-tools/pdf-split`. Extracts pages from a single PDF into one
or more output files, via `src-tauri/src/document_tools/split.rs`'s
`pdf_split` command.

### One Primitive Covers Every Mode

`pdf_split` takes a single `ranges: Vec<SplitRange>` — each entry an
ordered, 1-indexed page-number list plus a file-name stem. This one
shape covers:

- **Every page as a separate file**: N ranges, each a single page.
- **Custom ranges, one file per range**: one range per user-entered
  comma-separated segment.
- **Combine selected pages into one file**: a single range containing
  every selected page number, in order.

`extract_pages` (in `split.rs`) builds a brand-new, independent
`lopdf::Document` per range — the source document is never mutated
(read-only `get_pages`/`get_object` calls only; verified directly by a
test asserting the source's object count is unchanged after
extraction). Referenced resources (fonts, content streams, images) are
recursively copied into the new document so each extracted page
renders correctly standalone, not just its own page dictionary.

### Range Parser (Frontend)

`src/lib/documentTools/pageRanges.ts`'s `parsePageRanges(input,
maxPage)` is a small, pure, dependency-free parser — deliberately
separate from any PDF-specific code so it stays trivially unit-testable
and reusable by a future tool needing the same `1-3,5,8-10` syntax
(e.g. a future PDF-to-Images page range). Handles every edge case the
originating directive called out: empty/whitespace-only input, page
zero, negative pages, a reversed range (`5-3`), an out-of-range page,
duplicate/overlapping ranges (deduped, first-seen order preserved),
invalid punctuation, an empty segment from a stray comma, non-numeric
text, and an extremely long expression (rejected past 2000 characters).
19 Vitest tests cover this exhaustively.

### Validation

Same PDF-level checks as Merge (signature, size, parseable, not
encrypted) before any extraction begins, plus:

- Every requested range must be non-empty.
- Every page number in every range must be within `1..=page_count`
  (checked both by the frontend parser, against the real page count
  from `pdf_quick_info`, and independently by the Rust command itself
  — defense in depth, since the frontend check alone could in principle
  be bypassed).

### Output Naming

Safe, human-readable stems derived from the source file name — e.g.
`report-page-3.pdf`, `report-pages-1-3.pdf`, `report-extracted.pdf` —
never an internal UUID (only the *directory* they live in is a UUID,
per `write_job_outputs`; the file names themselves are always
readable). `sanitize_output_stem` (shared with any future tool needing
a safe stem-only sanitizer) strips anything outside
`[A-Za-z0-9_ -]`.

### Multiple Outputs, One Job Directory

`write_job_outputs` (generalized from `write_job_output` this slice)
writes every output from one operation into a single shared job
directory, so "Reveal in Finder" on any one output shows the whole
batch together — each individual file write is still independently
temp-then-rename atomic.

### UI

`PdfSplitView.tsx`: select one PDF, see its real page count; choose
"split every page" or "custom ranges"; for custom ranges, a live
preview shows either the resulting file count or a real validation
error as you type, plus a "combine into a single file" checkbox;
**Split PDF** produces real output files, each with its own
Open/Reveal (`OutputListActions`, generalizing `OutputActions` for a
multi-output job).

### Testing

- **Rust** (`split.rs`, 7 tests): single-page extraction; extracting
  pages in caller-requested order (not source order); combining a
  non-contiguous selection into one output; rejecting an out-of-range
  page and an empty page list; the extracted document reopening with
  the right page count; the source document's object count provably
  unchanged after extraction.
- **Playwright** (`e2e/documentToolsPdfSplit.spec.ts`, WebKit, 4 tests):
  "every page" mode producing one file per page of a real 3-page
  fixture PDF; custom ranges producing one file per range with a live
  preview and a real out-of-range validation error; combining selected
  pages into a single file; a real network-request audit.

### Known Gaps

- **No visual page-thumbnail selector.** The originating directive's
  "3.4 Page thumbnail selector" (lazy PDF.js-rendered thumbnails,
  click/keyboard multi-select, select all/clear all) was deliberately
  not built this slice — the text-based range input already delivers
  the same underlying capability (arbitrary page selection, including
  non-contiguous combine-into-one-file), and a real thumbnail grid
  (lazy rendering, virtualization for large documents, keyboard
  roving-tabindex selection) is substantial, separate UI work in its
  own right. **This tool is genuinely usable without it, but is not
  the fully-specified feature** — reported as partially complete, not
  complete, per this project's own "do not mark partial features
  complete" rule.
- No cancellation (same rationale as Merge — fast enough operations
  that no real cancel hook exists yet).

## PDF Page Organizer — Implemented

`/document-tools/pdf-organize`. Non-destructively reorders, rotates,
and/or removes pages from a single PDF, then exports one new PDF, via
`src-tauri/src/document_tools/organize.rs`'s `pdf_organize` command.

### How It Works

`pdf_organize` takes an ordered list of `{ sourcePage, rotateBy }`
entries — one per *surviving* page, in final order; any source page
simply not included is the delete. `build_organized_document` (closely
mirroring `split.rs`'s `extract_pages`) builds a brand-new
`lopdf::Document`, copying each requested page's dictionary (with its
`Parent` repointed and `/Rotate` incremented — `((current + delta) %
360 + 360) % 360`, so e.g. requesting +450° on a page already rotated
270° correctly lands on 360→0°+90°=... — verified by a dedicated test)
plus every resource it references. The source document is read-only
throughout (verified by a test asserting its object count is unchanged
afterward).

### UI

`PdfOrganizeView.tsx`: select one PDF, see every page listed with its
current rotation; **Move up/down** (reorder), **Rotate left/right**,
**Remove**/**Restore** (a removed page is greyed out, not deleted from
the list — undoable any time before export, per "4.1 Supported pending
operations"); **Export organized PDF** is disabled once every page is
removed, and re-enabled the instant one is restored. Nothing is
written until Export is clicked.

### Validation

Same PDF-level checks as Merge/Split (signature, size, parseable, not
encrypted), plus: at least one page must remain selected
(`no_pages_selected`), every `rotateBy` must be a multiple of 90
(`invalid_rotation`), every `sourcePage` must be within the real page
count (`page_out_of_range`) — all enforced Rust-side regardless of
what the frontend already prevents.

### Testing

- **Rust** (`organize.rs`, 9 tests): reordering; rotating a page;
  rotation accumulating correctly modulo 360; deleting pages not
  included; rejecting an all-deleted (empty) selection; rejecting a
  non-90°-multiple rotation; rejecting an out-of-range page; a combined
  reorder+rotate+delete reopening correctly; the source document's
  object count provably unchanged after building the organized output.
- **Playwright** (`e2e/documentToolsPdfOrganize.spec.ts`, WebKit, 3
  tests): reordering, rotating, and removing a page then exporting
  produces one real output file; removing every page disables Export
  and restoring one re-enables it; a real network-request audit.

### Known Gaps

- **No visual page-thumbnail interface** (same reasoning as PDF
  Split's "Known Gaps" — a numbered list with accessible Move-up/down/
  rotate/remove controls delivers the same underlying capability
  without the substantial additional work of lazy-rendered PDF.js
  thumbnails with drag handles). Reported as partially complete for
  this reason, not complete.
- No dedicated undo/redo stack beyond Remove/Restore toggling — reorder
  and rotation changes are only reversible by manually reversing them
  (e.g. rotating back the other way), not a multi-step undo history.
  The originating directive marks redo as conditional ("where
  architecture remains simple") — a full undo/redo stack was judged not
  simple enough to include this slice.

## Images to PDF — Implemented

`/document-tools/images-to-pdf`. Combines one or more JPEG/PNG/WebP
images into a single PDF (one image per page), via
`src-tauri/src/document_tools/images_to_pdf.rs`'s `images_to_pdf`
command — built directly on `lopdf` object construction, no
`printpdf` (see [DEPENDENCIES.md](DEPENDENCIES.md) for why that
dependency was evaluated and rejected).

### How Images Become PDF Pages

Each image becomes an `Image` XObject placed on its own new page via a
`cm`/`Do` content-stream operator pair (scale + translate, then paint).
Two embedding paths, chosen by the `quality` option:

- **Lossless** (default): every image, regardless of original format,
  is decoded and re-embedded as raw RGB8 samples with no filter set.
  `Document::compress()` (called once before saving) FlateDecodes it —
  genuinely lossless, at the cost of a PNG/WebP input losing whatever
  compression it already had (a real, documented trade-off — this
  tool does not attempt to pass PNG's own zlib stream through
  directly, since PDF's `FlateDecode`-filtered image XObjects expect
  raw pixel samples, not a PNG container).
- **High/Medium/Low**: every image is re-encoded as a fresh baseline
  JPEG at that quality (90/70/50, via `image::codecs::jpeg::JpegEncoder`
  — already a dependency, no new crate needed) and embedded with
  `/Filter /DCTDecode`. `lopdf`'s own `Stream::compress` only touches
  streams that don't already have a `/Filter`, so these are left
  untouched by that same `compress()` call — never double-compressed.

### Page Size, Orientation, and Fit

- **Page size**: `Auto` derives the page directly from the image's own
  pixel dimensions (96 px = 1 inch, a documented simplification — most
  image formats don't reliably carry real DPI metadata), or a fixed
  `A4`/`Letter`.
- **Orientation**: `Auto` (on a fixed page size, swaps to landscape
  only if the image itself is wider than tall; on `Auto` page size,
  a no-op — the page already matches the image), `Portrait`, or
  `Landscape` (both force-swap a fixed page size's own dimensions).
- **Fit**: `Contain` scales the image uniformly to fit fully inside
  the page, centered (letterboxed); `Fill` stretches non-uniformly to
  exactly cover the page — may distort the aspect ratio, a documented
  trade-off of the simple two-option model this tool exposes (no
  "cover + crop" third option).

### Validation

Real per-image checks mirroring `attachments.rs`'s own image
validation exactly (same constants: 25 MB max size, 20,000px max
dimension, 100,000,000px max total pixels) — a full decode (not just a
magic-number sniff) confirms genuinely valid, renderable image bytes.
Rejects anything beyond JPEG/PNG/WebP. At least one image is required;
at most 200 per operation.

### UI

`ImagesToPdfView.tsx`: select one or more images, reorder via Move up/
down, remove any, page-size/orientation/fit/quality selects, a
plain-text output filename, **Create PDF**, then real Open/Reveal/
Start-another actions.

### Testing

- **Rust** (`images_to_pdf.rs`, 10 tests): decoding a valid PNG and a
  valid JPEG; rejecting empty/non-image bytes; `Auto` page size
  deriving correctly from image pixel dimensions; A4 portrait/
  landscape sizing; `Contain` centering and preserving aspect ratio;
  `Fill` stretching to the exact page size; a real end-to-end PDF
  (PNG + JPEG pages) reopening with the right page count.
- **Playwright** (`e2e/documentToolsImagesToPdf.spec.ts`, WebKit, 4
  tests): combining two real images into a PDF with non-default
  options (A4, High quality) applied; removing a selected image; an
  invalid file rejected with a real inline error; a real
  network-request audit.

### Known Gaps

- No image preview thumbnails in the selection list (filename/size
  only) — a real screenshot/rendered preview would need either a
  client-side decode-to-canvas step or a round-trip through Rust; not
  built this slice.
- No margin control (the originating directive's "5.1 Input UI" also
  lists "Margin selection" — `Contain` fit already avoids images
  touching the page edge whenever the aspect ratio doesn't exactly
  match the page's, but there is no independent, user-adjustable
  margin setting).

## PDF to Images — Implemented

`/document-tools/pdf-to-images`. Renders selected pages of a PDF to
PNG or JPEG, entirely client-side via the existing PDF.js
infrastructure this app already ships for its PDF viewer
(`src/lib/pdf/loadPdfjs.ts`, `usePdfDocument`) — **no new Rust PDF-
parsing command was needed for this tool at all.**

### Architecture: Real Client-Side Rendering, One New Generic Command

`src/lib/documentTools/pdfToImages.ts`'s `renderPdfPagesToImages`
opens the selected file via a `URL.createObjectURL(file)` blob URL fed
straight into PDF.js's own `getDocument({ url })` (the same loading
path `usePdfDocument` already uses for attachment-resolved URLs), then
renders each requested page **sequentially, one at a time** — a fresh
offscreen `<canvas>` per page, released immediately after
`canvas.toBlob()` extracts its bytes — so memory stays bounded
regardless of how many pages are requested, never holding the whole
document's worth of rendered pages in memory at once. Real
cancellation: a ref-backed flag is polled between pages (not
mid-render), so Cancel takes effect before the next page starts
rather than waiting for the whole batch.

Since the actual work (parsing, rendering, encoding) already happens
entirely in the browser, this tool doesn't need a bespoke Rust
PDF-handling command — only a generic
`save_document_tool_outputs(files: Vec<{fileName, bytes}>)` command
(`src-tauri/src/document_tools/mod.rs`) that writes already-finished
file bytes into one shared `document_tools_output` job directory,
reusing the exact same `write_job_outputs` atomic-write machinery
every other tool already gets. This is a real, deliberate
architectural distinction from Merge/Split/Organize/Images-to-PDF
(which all need `lopdf` because they manipulate real PDF *structure*,
not just render pixels).

### UI

`PdfToImagesView.tsx`: select a PDF, see its real page count (via
PDF.js, not `pdf_quick_info` — this tool never invokes a PDF-parsing
Rust command); "All pages" or a custom range (the same
`parsePageRanges` parser Split/Organize also use); a DPI-style quality
preset (Screen 72 / Print 150 / High 300 — mapped to PDF.js's own
`scale` viewport parameter, since PDF.js itself has no direct "DPI"
concept); PNG or JPEG format, with a quality slider for JPEG; a real
per-page progress indicator ("Rendering page X of Y") with a working
Cancel button; real per-output Open/Reveal actions.

### Validation

An encrypted PDF is detected via PDF.js's own `password-required`
state (the same mechanism the PDF viewer already surfaces) and refused
with a clear message — consistent with every other Document Tools
tool's "detect encryption, refuse, never misreport as corrupt" policy,
even though this tool never touches `lopdf` at all.

### Testing

- **Playwright** (`e2e/documentToolsPdfToImages.spec.ts`, WebKit, 4
  tests): exporting all pages of a real 3-page fixture PDF produces
  three real output files; a custom range with live validation (a real
  out-of-range error, then a real 2-file export); JPEG format with a
  quality slider still produces real `.jpg` outputs; a real
  network-request audit (excluding the same-origin `blob:`/`data:` URLs
  PDF.js's own object-URL loading and the harness's fake IPC layer
  legitimately use — see `e2e/whiteboards.spec.ts`'s own network audit
  for the established exclusion pattern this reuses).
- No dedicated Rust tests this slice — there is no new PDF-parsing
  Rust code to test; the one new Rust command
  (`save_document_tool_outputs`) is a thin, generic wrapper around
  already-tested `write_job_outputs` plumbing.

### Known Gaps

- No page-thumbnail preview before export (same reasoning as Split/
  Organize's "Known Gaps").
- DPI presets are fixed (72/150/300), not a free-form numeric input.

## PDF Metadata Inspector — Implemented

`/document-tools/pdf-metadata`. Real Info-dictionary fields, page
count, encryption state, selectable-text presence, and a page-
dimensions summary, via `src-tauri/src/document_tools/metadata.rs`'s
`pdf_inspect` command — the final tool completing this session's PDF
Tools suite (Merge/Split/Organize/Images-to-PDF/PDF-to-Images/
Metadata).

### How It Works

`lopdf::Document::load_metadata_mem` (the same cheap, page-tree-free
read `pdf_quick_info` already uses) supplies title/author/subject/
keywords/creator/producer/creation+modification dates/page count/
version/encrypted directly. For an **encrypted** PDF, inspection stops
there — no full parse is attempted, since none of title-dictionary
data more than that is retrievable without a password anyway (`
has_selectable_text`/`first_page_size`/`uniform_page_size` are all
`None`, shown in the UI as "Unknown (encrypted)", never fabricated as
`false`/a guessed size). For a **non-encrypted** PDF, a full
`load_pdf` parse reads:

- **Page dimensions**: the first page's real `MediaBox` (converted to
  a plain `(width, height)` in points), plus whether every other page
  shares that exact size.
- **Selectable-text presence**: `Document::extract_text` sampled
  against **at most the first 3 pages** — a real, not fabricated,
  signal (a page that decodes to only whitespace/empty text counts as
  "no selectable text," the scanned-PDF case), deliberately bounded so
  inspecting a huge PDF doesn't require extracting text from every
  page just to answer a yes/no question.

### UI

`PdfMetadataView.tsx` shows every field above in a plain label/value
list, plus **Copy metadata** (to the clipboard, as JSON) and **Export
as JSON** (written via the same generic `save_document_tool_outputs`
command PDF-to-Images introduced, so the export gets real Open/Reveal
actions on its own output file).

### Known Gaps

- **No "Open"/"Reveal" for the *inspected* PDF itself** — only for the
  optional JSON export. The inspected file is a plain browser `File`
  object (selected via `<input type="file">`, per this session's
  bytes-in architecture); browsers deliberately do not expose a real
  filesystem path for a File a user picked, so there is no path this
  tool could hand to a "reveal in Finder" command even in principle.
  This is a structural limitation of the bytes-in design, not an
  oversight — a future tool needing this would have to use a native
  file-open dialog (`tauri-plugin-dialog`) instead of a plain
  `<input type="file">`, a real trade-off not made this session.
- **No embedded-attachment count.** The originating directive's "PHASE
  7" spec also lists this; `lopdf` doesn't expose a simple embedded-
  file count without walking the `/Names/EmbeddedFiles` tree, which
  isn't implemented this slice — not shown, not fabricated as `0`.
