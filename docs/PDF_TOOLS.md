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

## Split, Organize, Images-to-PDF, PDF-to-Images, Metadata — Not Started

See [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md)
"Known Gaps."
