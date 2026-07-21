# NexaNote Session Handoff

This file tracks cross-session state for autonomous continuation. It must
never contain secrets, database contents, page text, attachment paths, or
other user content — only repository/process state.

## Current status (2026-07-19, Document Studio and Editor Productivity session)

- **Branch:** `main` (no remote configured — local-only repository)
- **Working tree:** clean immediately after each commit below
- **Starting HEAD this session:** `9c3a699` ("Update session handoff,
  roadmap, schema, and dependency docs") — verified via real `git log`
  before any change, matching the directive's own expected value
  exactly (not trusted blindly — re-verified against real `git log`).
- **HEAD after this session so far:** see the top of `git log` — this
  section is updated after every commit in this session, so trust the
  most recent commit list below over this prose if they ever disagree.
- **Commits from this session so far:**
  1. "Add NexaNote PDF merge" (Document Tools shell + PDF Merge, the
     first complete Document Tools vertical slice)
  2. "Add NexaNote PDF split and extraction" (PDF Split/page-extraction
     — every-page/custom-ranges/combine-into-one-file modes, a fully
     tested page-range parser; partially complete — no visual
     thumbnail selector yet, see `docs/PDF_TOOLS.md` "Known Gaps")
  3. "Add NexaNote PDF page organizer" (non-destructive reorder/
     rotate/remove-with-restore, then Export; partially complete —
     same "no visual thumbnails yet" caveat as Split)
  4. "Add NexaNote images to PDF" (combine JPEG/PNG/WebP images into
     one PDF, direct lopdf object construction, no printpdf; page
     size/orientation/fit/quality options)
  5. "Add NexaNote PDF to image export" (renders PDF pages to PNG/JPEG
     entirely client-side via existing PDF.js infrastructure — no new
     Rust PDF-parsing command; sequential per-page rendering, real
     cancellation, bounded memory)
  6. "Add NexaNote PDF metadata inspector" (real Info-dictionary
     fields, page count/version, encryption state, a real
     selectable-text signal, page-dimensions summary; completes the
     entire PDF Tools category)
  7. "Add NexaNote LibreOffice detection" (a single hardcoded macOS
     path check, real `--version` probe with timeout, optional real
     self-test conversion; real finding — LibreOffice is not installed
     on this development machine)
  8. "Add NexaNote text focused PDF to DOCX conversion" (real per-page
     text extraction, paragraphs, page breaks, XML escaping, real
     scanned-PDF detection; a hand-built OOXML writer, no new
     dependency — not blocked by LibreOffice's absence)
  9. "Add NexaNote page export" (Markdown/plain text/HTML/NexaNote
     JSON — 4 of the originally-scoped 6 formats; Page-to-PDF/
     Page-to-DOCX are a documented, deliberate gap, see
     `docs/PAGE_EXPORT.md` "Known Gaps"; no Rust/Tauri IPC involved at
     all — a plain browser Blob download, reusing the whiteboard
     export feature's own pattern)
  10. "Add NexaNote user-saved whiteboard templates" (save any open
      whiteboard as a personal reusable template with a privacy scan +
      keep/remove choice for page links/local images; full CRUD —
      list/search/use/edit/duplicate/delete/export/import; extends the
      previously-reserved `whiteboards.is_template`/`template_category`
      columns via one new nullable column, migration 0010)
  11. "Expand NexaNote built-in whiteboard template gallery" (15 more
      templates beyond the original 5 — 20 total — each carrying a
      category; a search box + category filter added to
      `TemplatePickerDialog.tsx` once the gallery reached that size; no
      Rust/migration change)
  12. "Add NexaNote editor Tab/Shift+Tab indentation" (verified
      paragraph/heading/list nesting, table cell navigation, and
      toolbar Increase/Decrease indent buttons are all already
      `@blocknote/core`/`@blocknote/react` built-ins; built real
      4-space, multi-line-selection-aware indent/outdent for code
      blocks, the one genuine gap; no Rust/migration change)
  13. "Add NexaNote text alignment" (verified Left/Center/Right
      alignment, multi-block application, and safe attachment/code-block
      skipping are all already `@blocknote/core`/`@blocknote/react`
      built-ins; added the one real gap — a Justify button via a custom
      `NexaNoteFormattingToolbar`; added save-time codec validation
      falling back invalid alignment values to `left`; added HTML
      export fidelity; no Rust/migration change) — first commit of the
      new "NEXANOTE EDITOR COMPLETION AND GLOBAL SEARCH" directive
  14. "Add NexaNote content positioning" (a shared
      `PageContentColumn` component the breadcrumb/title/metadata and
      the editor all now render inside, fixing a real pre-existing
      inconsistency where only the editor's own private wrapper
      applied the `pageWidth` preference; a new `contentPosition`
      workspace preference, default `centered`; no Rust/migration
      change)
  15. "Add NexaNote focus mode" (session-only `focusMode` on
      `uiStore`, hiding the sidebar/right panel without touching their
      own state; keyboard shortcut + dedicated exit button; a real
      Escape-priority bug found and fixed — bubble-phase `window`
      listener ran after dialogs' own `document`-level bubble
      listeners, fixed via capture phase; no Rust/migration change)
  16. "Add NexaNote reading mode" (verified `BlockNoteView`'s
      `editable` prop already gates drag handles/slash menu/table
      handles at the BlockNote core-extension level; added real
      link-click-to-open via the already-granted `opener:default`
      capability and already-installed `@tauri-apps/plugin-opener`
      package, previously unused in the frontend; a real async-timing
      test bug found and fixed — polled instead of asserting
      synchronously right after a dynamic `import()`; no Rust/migration
      change)
  17. "Add NexaNote page find and replace" (`Cmd/Ctrl+F` panel scoped
      to the active page's editor; a pure Turkish-locale-aware matcher
      [`toLocaleLowerCase("tr")`, Unicode-aware whole-word boundaries]
      plus a ProseMirror extension mapping matches to real document
      positions and rendering runtime-only decorations; replace via
      `tr.insertText` for mark-preserving formatting; attachment
      blocks structurally excluded from search by skipping their
      subtrees during the `doc.descendants()` walk; disabled in
      Reading Mode/history preview; Escape-priority guard extended to
      recognize the find panel. 18 new Vitest tests (full Turkish
      Unicode coverage), 17 new Playwright tests. Several real test-
      authoring bugs found and fixed while getting the new Playwright
      spec green: `getByLabel("Find")` substring-ambiguity against
      "Find and replace"/"Close find and replace" [fixed with
      `{ exact: true }`], a missing editor-focus click before a slash
      command, and a keyboard-only text-selection sequence that didn't
      reliably trigger BlockNote's formatting toolbar [fixed with a
      real mouse-drag selection]; no Rust/migration change. See
      `docs/FIND_AND_REPLACE.md`.)
  18. "Add NexaNote table of contents" (a collapsible panel deriving a
      flat, ordered list of H1-H3 headings from the live document on
      every `onChange` — never stored; a new `showTableOfContents`
      workspace preference, default collapsed; empty/duplicate heading
      handling; real click-to-scroll via `editor.setTextCursorPosition`
      + `scrollIntoView`; keyboard arrow navigation between entries;
      hidden during Focus Mode [same "nonessential nav chrome"
      treatment as the sidebar], fully functional during Reading Mode;
      a documented, honest gap for version-history preview [that
      preview is plain-text only, no live editor to build a TOC
      against]; exported `extractInlineText` from `pageContentCodec.ts`
      for reuse rather than duplicating heading-text flattening logic;
      no Rust/migration change. See `docs/TABLE_OF_CONTENTS.md`.)
  19. "Add NexaNote page metrics" (word/character/reading-time and
      attachment/audio/whiteboard counts, derived alongside the table
      of contents via the same `onChange` notifier pattern — never
      stored; save status itself was already fully implemented before
      this slice, so this adds only the metrics next to it; word
      counting via `Intl.Segmenter("tr", ...)` [correct for both
      Turkish and English, including agglutinated/apostrophe-joined
      Turkish forms] with a whitespace-split fallback, both paths
      independently unit-tested by directly removing/breaking
      `Intl.Segmenter`; reading time floored at 1 minute once any
      words exist, labeled "~N min read" to signal it's a
      non-scientific estimate; no Rust/migration change. See
      `docs/PAGE_METRICS.md`.)
  20. "Add NexaNote page to PDF export" (real, local PDF generation —
      no browser print dialog, no cloud, no screenshot — via direct
      `lopdf` object construction; a TypeScript draw-plan builder
      [`pdfDrawPlan.ts`] reusing the existing block model and
      attachment/whiteboard repositories, handed to a new Rust command
      [`page_to_pdf.rs`] that performs real text layout: word wrap,
      page breaks, headings, real incrementing numbered-list counters,
      quote bars, code-block backgrounds, table grids, real `/Annots`
      link annotations, and image placement; PDF standard-14 fonts
      with WinAnsiEncoding, no font embedded, Turkish
      ı/İ/ş/ğ substituted with their closest ASCII form [ç/ö/ü
      render correctly, already WinAnsi-representable] — a documented,
      deliberate scope limitation; a whiteboard block exports its
      cached thumbnail PNG as a real embedded image. **Two real bugs
      found and fixed via actually rendering a generated PDF** with
      `qlmanage -t` [macOS's own QuickLook/PDFKit engine, independent
      of `lopdf`'s own parser]: a bullet glyph rendering as `?`
      [cp1252's 0x80-0x9F symbol range needed explicit mappings], and
      — more seriously — every non-ASCII character rendering as UTF-8
      mojibake because the content stream was built as a Rust `String`
      and WinAnsi bytes aren't valid UTF-8 alone
      [`String::from_utf8_lossy` was silently corrupting them; fixed
      by changing the content buffer to `Vec<u8>` and splicing bytes
      in directly]. No `printpdf` [already rejected earlier in this
      project — see `docs/DEPENDENCIES.md`], no new dependency. See
      `docs/PAGE_TO_PDF_EXPORT.md`.)
  21. "Add NexaNote page to DOCX export" (a real, editable `.docx` —
      reused the PDF exporter's draw plan as-is [it was never
      PDF-specific], so no new TypeScript logic was needed, only a new
      Rust command drawing OOXML from the same `DrawOp`/`Run` types;
      real `w:tbl` tables, real `w:hyperlink` relationships, real
      embedded images including whiteboard thumbnails; no WinAnsi
      constraint unlike PDF, so no Turkish substitution needed; honest
      documented limitations [literal-text list markers, direct
      formatting instead of named heading styles]; validated with
      `file`, macOS's own `textutil -convert txt`, and a `qlmanage -t`
      thumbnail; no new dependency [reused `zip`, already added for
      the existing PDF-to-DOCX tool]. See
      `docs/PAGE_TO_DOCX_EXPORT.md`.)

### This session's directive (context for future continuation)

A large, 20-phase directive ("NEXANOTE DOCUMENT STUDIO AND EDITOR
PRODUCTIVITY") in this exact priority order: Document Tools shell → PDF
merge → PDF split/extraction → page organizer → images-to-PDF →
PDF-to-images → PDF metadata → LibreOffice detection → DOC/DOCX-to-PDF
→ text-focused PDF-to-DOCX → NexaNote page export → user-saved
whiteboard templates → expanded built-in whiteboard template gallery →
editor Tab/indentation → text alignment → focus/reading mode → find
and replace → table of contents → page metrics → (optional) SQLite
FTS5 global search. Explicit instruction: complete coherent vertical
slices in priority order, one commit per slice, continue automatically
between slices without asking, stop at a clean phase boundary when
session capacity ends.

**Real finding carried over from the prior session, still true**: no
LibreOffice is installed on this machine
(`/Applications/LibreOffice.app` does not exist, `soffice` not on
`PATH`) — re-confirmed at the start of this session. This blocks any
real runtime verification of DOC/DOCX-to-PDF conversion in this
environment specifically (not a reason to skip implementing it when
that phase is reached, but a reason it cannot be marked complete
without a real local PDF being generated and reopened — per this
session's own explicit reporting rule). PDF-to-DOCX (text-focused) does
**not** depend on LibreOffice at all (pure `lopdf`/PDF.js text
extraction + a DOCX-writing library) and is unaffected by this.

This session started by re-verifying repo state from scratch: confirmed
HEAD, clean tree, no remote, no concurrent process, and read
`docs/SESSION_HANDOFF.md` before any code change, per the directive's
own explicit instruction. Baseline gates before this session's first
change: 101 Rust, 613 Vitest (post-slice-4 baseline; see below), 95
Playwright.

### Follow-up directive: "NEXANOTE EDITOR COMPLETION AND GLOBAL SEARCH"

Issued after commit 12 (Tab/Shift+Tab indentation) landed, continuing
from the same clean repository state — this is the direct successor to
the 20-phase directive above, covering everything that directive's own
priority order still had left after Phase 14 (indentation): text
alignment → content positioning → focus mode → reading mode → find and
replace → table of contents → page metrics → Page-to-PDF export →
Page-to-DOCX export → FTS5 search foundation → global search UI →
Cmd+K command palette → final regression audit. Same standing rules
(one commit per coherent slice, `docs/SESSION_HANDOFF.md` updated after
every commit, never push/amend/force, real tests before every commit,
`npm run tauri build -- --debug` after Rust/migration/PDF-DOCX-generation
changes). Baseline re-verified at the start of this directive: HEAD
`9b5ae4c`, clean tree, no remote, 64 Vitest files / 715 tests, 157
Playwright, 157 Rust, typecheck/lint/`cargo fmt`/`cargo clippy`/build
all clean — matched the directive's own stated expected state exactly.

## This session's Slice 1 — Document Tools shell + PDF Merge (commit "Add NexaNote PDF merge")

Combined into one commit per the directive's own instruction ("the
Document Tools shell should only be committed when it has at least one
working end-to-end operation").

- **Dependency**: `lopdf = "0.44.0"` (MIT, pure Rust) — see
  [DEPENDENCIES.md](DEPENDENCIES.md) "`lopdf` (Document Tools — PDF
  Merge)" for the full evaluation, including `printpdf` being added
  then removed after `cargo add` revealed a large, unnecessary
  transitive dependency tree.
- **Architecture**: every `document_tools` command is bytes-in/
  bytes-out (`Vec<u8>`, never a path) — no new filesystem-access
  capability at all. Output is written to a dedicated sandboxed
  `$APPDATA/document_tools_output/<job id>/<file name>` directory
  (fresh UUID per job, atomic temp-then-rename write), never SQLite,
  never the `attachments` table. See
  [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md).
- **Built**: `/document-tools` home screen (sidebar-linked, not hidden
  in Settings) with PDF Tools/Office Conversion/NexaNote Export
  categories — only **Merge PDFs** is a real working button, every
  other tool an honestly-labeled "Coming soon" card, never a disabled
  button implying a feature that silently does nothing; a shared
  conversion job state machine (`src/lib/documentTools/jobTypes.ts`);
  `/document-tools/pdf-merge` — select 2+ PDFs, see real filename/
  size/page count/encryption status per file (`pdf_quick_info`,
  shared plumbing also meant for the future metadata inspector),
  reorder via Move up/down (chosen over raw drag-and-drop for
  keyboard/screen-reader accessibility), remove/add files, a real
  merge (rejecting encrypted PDFs with a clear, distinct error, never
  misreporting them as "invalid"), real Open/Reveal/Start-another
  actions on the real output file.
- **Tests**: 14 new Rust tests (`src-tauri/src/document_tools/`), 5 new
  Playwright tests (`e2e/documentToolsPdfMerge.spec.ts`) including a
  real network-request audit.
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 115 passing
  (101 baseline + 14 new); `npm run test -- --run` 640 passing
  (unchanged — no Vitest-covered code touched this slice, only Rust +
  Playwright-covered frontend); `npx playwright test` 106 passing (101
  baseline + 5 new); `npm run build` and `npm run tauri build --
  --debug` both succeeded (a new native crate dependency and new native
  commands made a real Tauri build required per this project's own
  policy).
- **Explicitly not built this slice**: everything else on the
  Document Tools home screen — Split, Organize, Images-to-PDF,
  PDF-to-Images, PDF metadata inspector, DOC/DOCX-to-PDF, PDF-to-DOCX,
  NexaNote page export. See
  [DOCUMENT_TOOLS_ARCHITECTURE.md](DOCUMENT_TOOLS_ARCHITECTURE.md)
  "Known Gaps."

## This session's Slice 2 — PDF Split and Extraction (commit "Add NexaNote PDF split and extraction")

- **Built**: `src-tauri/src/document_tools/split.rs`'s `pdf_split`
  command — one primitive (`ranges: Vec<{file_stem, pages}>`) covering
  every mode: every-page-separate (N single-page ranges), custom
  ranges (one per user-entered segment), combine-into-one-file (one
  range with several page numbers). Extracted pages come from a
  brand-new `lopdf::Document` per range — the source is never mutated
  (verified by a test asserting its object count is unchanged
  afterward) — with referenced resources (fonts, streams, images)
  recursively copied so each extracted page renders standalone.
  `write_job_output`/`write_job_outputs` generalized so multiple
  outputs from one operation share a single job directory.
- **Frontend**: `src/lib/documentTools/pageRanges.ts`'s
  `parsePageRanges` — a small, pure, PDF-library-independent parser for
  `1-3,5,8-10` syntax, handling every edge case from the originating
  directive (empty, page zero, negative, reversed, out-of-range,
  duplicate/overlap dedup, invalid punctuation, empty segment,
  non-numeric, extremely long). `PdfSplitView.tsx` — select one PDF,
  choose a mode, live preview (file count or a real validation error)
  as you type, real per-output Open/Reveal actions
  (`OutputListActions`, generalizing `OutputActions`).
- **Explicitly not built this slice**: the visual page-thumbnail
  selector (lazy PDF.js thumbnails, click/keyboard multi-select) the
  originating directive's "3.4" describes — the text-range input
  already delivers the same underlying capability (including
  non-contiguous combine-into-one-file), but this is genuinely a
  **partially complete** tool per this project's own honest-reporting
  rule, not a complete one. See `docs/PDF_TOOLS.md` "Known Gaps" for
  the full reasoning.
- **Tests**: 7 new Rust tests, 19 new Vitest tests (`pageRanges.test.ts`
  — the range parser, exhaustively), 4 new Playwright tests
  (`e2e/documentToolsPdfSplit.spec.ts`).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 122 passing
  (115 prior + 7 new); `npm run test -- --run` 659 passing (640 prior +
  19 new); `npx playwright test` 110 passing (106 prior + 4 new);
  `npm run build` and `npm run tauri build -- --debug` both succeeded
  (a new native command was added).

## This session's Slice 3 — PDF Page Organizer (commit "Add NexaNote PDF page organizer")

- **Built**: `src-tauri/src/document_tools/organize.rs`'s `pdf_organize`
  command — takes an ordered list of `{ sourcePage, rotateBy }` (one
  per surviving page, in final order; any source page simply not
  included is deleted), closely mirroring `split.rs`'s
  `extract_pages` approach (brand-new `lopdf::Document`, resources
  recursively copied, source never mutated). Rotation accumulates onto
  whatever `/Rotate` a page already has, modulo 360.
  `PdfOrganizeView.tsx`: a numbered page list with Move up/down,
  Rotate left/right, Remove/Restore (a removed page stays visible,
  greyed out, undoable any time before export — nothing is written
  until Export is clicked); Export disables once every page is
  removed, re-enables the instant one is restored.
- **Explicitly not built this slice**: a visual page-thumbnail
  interface (same reasoning as Split — the accessible numbered-list
  controls deliver the same underlying capability); a full undo/redo
  stack beyond Remove/Restore toggling.
- **Tests**: 9 new Rust tests, 3 new Playwright tests
  (`e2e/documentToolsPdfOrganize.spec.ts`).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 131 passing
  (122 prior + 9 new); `npm run test -- --run` 659 passing (unchanged —
  no Vitest-covered code touched this slice); `npx playwright test` 113
  passing (110 prior + 3 new); `npm run build` and `npm run tauri
  build -- --debug` both succeeded (a new native command was added).

## This session's Slice 4 — Images to PDF (commit "Add NexaNote images to PDF")

- **Built**: `src-tauri/src/document_tools/images_to_pdf.rs`'s
  `images_to_pdf` command — direct `lopdf` object construction (each
  image becomes an `Image` XObject on its own page via a `cm`/`Do`
  content-stream pair), no `printpdf`. `quality: "lossless"` embeds
  raw RGB8 samples (any input format), relying on
  `Document::compress()` to FlateDecode; any other quality re-encodes
  as a fresh baseline JPEG via `image::codecs::jpeg::JpegEncoder`
  (already a dependency) and embeds with `/Filter /DCTDecode`
  (`compress()` skips streams that already have a filter, so no
  double-compression). Page size (`Auto`/`A4`/`Letter`), orientation
  (`Auto`/`Portrait`/`Landscape`), and fit (`Contain`/`Fill`) are all
  real, independently tested geometry functions. Validation mirrors
  `attachments.rs`'s own image checks exactly (same size/dimension/
  pixel-count constants).
- **Frontend**: `ImagesToPdfView.tsx` — select images, reorder (Move
  up/down), remove, four option selects, **Create PDF**, real Open/
  Reveal/Start-another.
- **Tests**: 10 new Rust tests, 4 new Playwright tests
  (`e2e/documentToolsImagesToPdf.spec.ts`).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 141 passing
  (131 prior + 10 new); `npm run test -- --run` 659 passing (unchanged
  — no Vitest-covered code touched this slice); `npx playwright test`
  117 passing (113 prior + 4 new); `npm run build` and `npm run tauri
  build -- --debug` both succeeded (a new native command was added).

## This session's Slice 5 — PDF to Images (commit "Add NexaNote PDF to image export")

- **Built**: `src/lib/documentTools/pdfToImages.ts`'s
  `renderPdfPagesToImages` — real client-side rendering, reusing the
  existing PDF.js infrastructure (`loadPdfjs`, the same
  `getDocument`/`page.render` pattern `usePdfPageRender` already uses
  for the PDF viewer) rather than adding any Rust PDF-rendering
  dependency. Pages render sequentially (one offscreen `<canvas>` at a
  time, released immediately after `canvas.toBlob()` extracts its
  bytes) so memory stays bounded; a ref-backed cancel flag is polled
  between pages for real cancellation. `PdfToImagesView.tsx`: real
  page count via PDF.js itself, All-pages/custom-range (reusing
  `parsePageRanges`), a DPI-style quality preset (Screen/Print/High →
  PDF.js `scale`), PNG/JPEG format with a JPEG quality slider, a real
  "Rendering page X of Y" progress indicator with Cancel.
- A new generic Rust command,
  `save_document_tool_outputs(files: Vec<{fileName, bytes}>)`
  (`src-tauri/src/document_tools/mod.rs`), writes already-computed
  bytes into one job directory — reused by any future tool whose real
  work happens client-side, without a bespoke per-tool Rust command.
- **Real bug found and fixed while writing the network-request
  audit**: the test's own filter flagged the `blob:` object URL PDF.js
  itself loads the file from as an "external" request. Fixed by
  excluding `blob:`/`data:` explicitly — the same exclusion
  `e2e/whiteboards.spec.ts`'s own network audit already established;
  this slice's test now matches that precedent instead of introducing
  a second, inconsistent filter.
- **Tests**: 4 new Playwright tests
  (`e2e/documentToolsPdfToImages.spec.ts`) — no new Rust tests, since
  there is no new PDF-parsing Rust code (only the generic, thin
  `save_document_tool_outputs` wrapper).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 141 passing
  (unchanged — no new Rust logic beyond the generic wrapper); `npm run
  test -- --run` 659 passing (unchanged); `npx playwright test` 121
  passing (117 prior + 4 new); `npm run build` and `npm run tauri
  build -- --debug` both succeeded (a new native command was added).

## This session's Slice 6 — PDF Metadata Inspector (commit "Add NexaNote PDF metadata inspector")

- **Built**: `src-tauri/src/document_tools/metadata.rs`'s `pdf_inspect`
  command — `load_metadata_mem` supplies title/author/subject/
  keywords/creator/producer/dates/page count/version/encrypted
  directly (same cheap read `pdf_quick_info` already uses); for a
  non-encrypted PDF, a full parse additionally reads the first page's
  real `MediaBox` (+ whether every page shares that size) and a real
  selectable-text signal via `Document::extract_text` sampled against
  at most the first 3 pages (bounded, not a full-document extraction).
  An encrypted PDF stops at the cheap read — those three fields are
  `None`/"Unknown (encrypted)" in the UI, never fabricated.
  `PdfMetadataView.tsx` shows every field plus Copy-to-clipboard and
  Export-as-JSON (via the generic `save_document_tool_outputs` command
  from Slice 5).
- **This completes the entire PDF Tools category** from the
  originating directive's home-screen list (Merge, Split, Organize,
  Images-to-PDF, PDF-to-Images, Metadata) — Office Conversion
  (LibreOffice-dependent) and NexaNote page export are the remaining
  Document Tools categories.
- **Explicitly not built this slice**: an embedded-attachment count
  (not simply available from `lopdf` without walking the
  `/Names/EmbeddedFiles` tree); "Open"/"Reveal" for the *inspected*
  file itself (structurally not possible — a plain browser `File`
  carries no real filesystem path; only the optional JSON export gets
  real Open/Reveal).
- **Tests**: 5 new Rust tests, 4 new Playwright tests
  (`e2e/documentToolsPdfMetadata.spec.ts`).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 146 passing
  (141 prior + 5 new); `npm run test -- --run` 659 passing (unchanged);
  `npx playwright test` 125 passing (121 prior + 4 new); `npm run
  build` and `npm run tauri build -- --debug` both succeeded (a new
  native command was added).

## This session's Slice 7 — LibreOffice Detection (commit "Add NexaNote LibreOffice detection")

- **Built**: `src-tauri/src/document_tools/libreoffice.rs`'s
  `check_libreoffice_availability(run_self_test_flag: bool)` — checks
  exactly one hardcoded path
  (`/Applications/LibreOffice.app/Contents/MacOS/soffice`, no argument
  accepts a caller-supplied path at all), canonicalizes + verifies it
  still resolves inside the app bundle, runs `soffice --version` with
  a 10s timeout (background thread + `mpsc::recv_timeout`, since
  `std::process` has no built-in timeout), and — if requested — a real
  self-test: builds a genuinely valid minimal DOCX in memory (via the
  already-present `zip` crate), writes it to a fresh temp dir, runs a
  real `soffice --headless --convert-to pdf` with an isolated
  `-env:UserInstallation` profile, verifies a real `%PDF-`-signed
  output, then removes the entire temp dir regardless of outcome.
  Surfaced as a status line in `DocumentToolsHomeView.tsx`'s "Office
  Conversion" section (DOC/DOCX-to-PDF tool cards themselves remain
  "Coming soon" — conversion itself isn't built yet).
- **Real finding, re-confirmed via this feature's own logic (not just
  `ls`/`which` again)**: a Rust test
  (`reports_unavailable_when_not_installed_at_the_known_path`) asserts
  the real `check_libreoffice_availability(false)` call returns
  `Unavailable` on this development machine specifically.
- **New required doc created**: `docs/OFFICE_CONVERSION.md`. Also
  created `docs/PDF_TO_DOCX.md` (a not-started planning doc for the
  next, LibreOffice-independent phase — text-focused PDF-to-DOCX).
- **Tests**: 4 new Rust tests, 2 new Playwright tests
  (`e2e/documentToolsLibreOffice.spec.ts`, mocking `unavailable` — the
  same real finding this machine has — never a fabricated "ready").
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 150 passing
  (146 prior + 4 new); `npm run test -- --run` 659 passing (unchanged);
  `npx playwright test` 127 passing (125 prior + 2 new); `npm run
  build` and `npm run tauri build -- --debug` both succeeded (a new
  native command that spawns a real subprocess was added).

## This session's Slice 8 — Text-Focused PDF to DOCX (commit "Add NexaNote text focused PDF to DOCX conversion")

- **Built**: `src-tauri/src/document_tools/pdf_to_docx.rs`'s
  `pdf_to_docx` command — extracts text **per page** (not once for the
  whole doc, so page boundaries are known), builds paragraphs from real
  lines, inserts a real `<w:br w:type="page"/>` between source pages,
  XML-escapes extracted text, and writes the DOCX via a **hand-built
  OOXML writer on the existing `zip` crate — no new dependency** (same
  reasoning as rejecting `printpdf` earlier this session: the actual
  OOXML needed is simple enough that a full DOCX-generation crate would
  be unnecessary weight). `build_docx` **reopens its own output** via
  `zip::ZipArchive` before returning success — a genuine independent-
  read-path verification, not just trusting the writer. A separate,
  lighter `pdf_scanned_page_summary` command powers an upfront "this
  looks scanned" preview warning in `PdfToDocxView.tsx`, shown before
  the user even clicks Convert.
- **Scanned-PDF detection**: if every page's extracted text is empty,
  `pdf_to_docx` returns a distinct `ScannedPdfDetected` result —
  **never a silently-empty DOCX**. Verified in Playwright against a
  real fixture (`e2e/fixtures/no-text.pdf`, a genuinely empty PDF
  content stream, not a mocked flag).
- **Honest limitation, documented**: LibreOffice's confirmed absence
  on this machine (Slice 7's finding) means this DOCX's round-trip
  could not additionally be verified by opening it in a real
  Word-compatible application — the `ZipArchive`-based reopen +
  required-parts + real-text-content check is the strongest
  verification available in this environment. See
  `docs/PDF_TO_DOCX.md` "Honest limitation of this verification."
- **Tests**: 7 new Rust tests, 4 new Playwright tests
  (`e2e/documentToolsPdfToDocx.spec.ts`).
- **Gates**: typecheck/lint/fmt/clippy clean; `cargo test` 157 passing
  (150 prior + 7 new); `npm run test -- --run` 659 passing (unchanged);
  `npx playwright test` 131 passing (127 prior + 4 new); `npm run
  build` and `npm run tauri build -- --debug` both succeeded (new
  native commands were added).

## This session's Slice 9 — NexaNote Page Export (commit "Add NexaNote page export")

- **Scope decision, made explicit up front**: of the directive's
  6-format wish list (PDF, DOCX, Markdown, HTML, plain text, NexaNote
  JSON), only the 4 formats not requiring a real layout/print engine or
  a much heavier OOXML writer were built this slice: Markdown, plain
  text, HTML, NexaNote JSON. Page-to-PDF and Page-to-DOCX are an
  honest, documented gap (no UI entry point exists for them at all,
  matching this session's own "no fake UI" rule) — see
  `docs/PAGE_EXPORT.md` "Known Gaps".
- **No Rust/Tauri IPC at all**: unlike every Document Tools feature,
  page export's source content (the BlockNote block tree) is already
  in the browser, so `src/lib/pageExport/exportBlocks.ts` is pure
  TypeScript, and downloads reuse
  `src/lib/whiteboard/whiteboardExportImport.ts`'s exact
  `triggerDownload` Blob-URL-and-synthetic-`<a>`-click pattern — zero
  new Tauri capability, zero new CSP allowance.
- **Structure-preserving, not flattened**: unlike
  `pageContentCodec.ts`'s `extractPlainText` (built for FTS input),
  Markdown/HTML preserve heading levels, nested lists/checklists,
  quotes, fenced code blocks with language, tables, dividers, and
  inline bold/italic/code/strikethrough/links. Plain text has its own
  inline walker (`inlineToPlainText`) so it never leaks Markdown syntax
  characters.
- **Images embedded as self-contained `data:` URIs** (not a companion
  attachment folder) — a deliberate, documented scope simplification,
  resolved through the exact same attachment pipeline
  `src/lib/blocks/imageBlock.tsx` already uses. A missing/unresolvable
  attachment degrades to `[Image unavailable]`/`<em>Image
  unavailable</em>` rather than failing the whole export.
- **NexaNote JSON's attachment manifest** only ever includes
  `id`/`kind`/`originalName`/`mimeType`/`sizeBytes` — never
  `relativePath`, `sha256`, or any other internal/filesystem detail.
- **HTML safety**: all user text escaped; only `http:`/`https:`/
  `nexanote:` link `href`s pass through as real hyperlinks (anything
  else, e.g. a `javascript:` URI, is rewritten to `href="#"`); no
  `<script>` tag is ever emitted; every element is a hand-written
  literal with no user-controlled attribute names.
- **UI**: a new "Export page" icon-button + popover menu
  (`src/components/pageHeader/PageExportMenu.tsx`) added to
  `PageHeaderActions.tsx` next to Version History, hidden while page
  content is still loading (same gate as Version History).
- **Real finding surfaced while building this, not a pre-existing bug I
  introduced**: `PageHeaderActions`' `currentBlocks` prop
  (`src/views/PageView.tsx`'s `loadedBlocks`) is the page's
  last-*loaded* snapshot, not a live view of in-progress edits — it's
  set once when content finishes loading and never updated by the
  editor's `onChange`/autosave. Version History's own diff-against-
  current logic shares this same characteristic. Documented honestly in
  `docs/PAGE_EXPORT.md` "Known Gaps" rather than silently worked around
  or silently left unmentioned; fixing it would mean changing shared
  editor/header plumbing Version History also depends on, out of scope
  for this slice.
- **Playwright fixture note**: navigating to `/trash` in
  `e2e/fixtures/harnessMain.tsx`'s stub repository throws (`stub
  repository: listTrashedPages was called without an override`),
  crashing `TrashView` with no error boundary and unmounting the whole
  app — a pre-existing fixture gap unrelated to this feature, discovered
  while building a "navigate away and back" test helper. Worked around
  by navigating via the Whiteboards route instead (already exercised by
  `e2e/whiteboards.spec.ts`); the fixture itself was not changed.
- **Tests**: 16 Vitest unit tests (`exportBlocks.test.ts`, every block
  type's Markdown/HTML/plain-text mapping, HTML escaping/`javascript:`
  rejection, missing-attachment fallback, JSON manifest field
  allowlist), 4 Vitest integration tests (`PageExportMenu.test.tsx`,
  real `createTestRepository`-backed page, real Blob/anchor-click
  assertions), 7 Playwright tests (`e2e/pageExport.spec.ts`, real
  `download` events with real file content, a real network audit).
- **Docs**: created `docs/PAGE_EXPORT.md`; updated
  `docs/DOCUMENT_TOOLS_ARCHITECTURE.md` and `docs/FEATURE_ROADMAP.md`.

## This session's Slice 10 — User-Saved Whiteboard Templates (commit "Add NexaNote user-saved whiteboard templates")

- **Extends, never replaces**: `whiteboards.is_template`/
  `template_category` were reserved-but-unused since migration 0007
  (built-in template gallery). This slice adds exactly one new column
  (`template_description`, migration 0010, plain `ADD COLUMN`) and puts
  the other two to real use for the first time — a template is simply
  a `whiteboards` row with `is_template = 1`.
- **Repository**: 6 new `WhiteboardRepository` methods
  (`listUserTemplates`, `saveWhiteboardAsTemplate`,
  `updateTemplateMetadata`, `duplicateTemplate`,
  `deleteTemplatePermanently`, `createWhiteboardFromTemplate`), all
  built on the existing `whiteboards`/`whiteboard_files` tables — no
  new table. `saveWhiteboardAsTemplate`/`duplicateTemplate`/
  `createWhiteboardFromTemplate` each create a **new** row and never
  mutate their source. `whiteboard_files` rows are duplicated (never
  physically re-copied — the underlying attachment file is
  content-addressed and immutable) when the caller opts to keep local
  images.
- **Privacy scan** (`src/lib/whiteboard/templatePrivacyScan.ts`): real
  counts (never fabricated) of page links (`nexanote://page/<uuid>`)
  and local images (`type: "image"` elements) in a scene, shown to the
  user only when actually present, with a per-concern keep/remove
  choice before saving. `stripLocalImages` removes the element
  entirely rather than leaving a dangling `fileId` — without a copied
  `whiteboard_files` row it would otherwise render as a permanently
  broken image.
- **"Save as template" captures the live canvas**, not a stale
  autosaved snapshot: `WhiteboardEditorView.tsx`'s handler calls
  Excalidraw's own `serializeAsJSON` on the open canvas at the moment
  the dialog opens, so both the privacy scan and the eventual save
  reflect exactly what's on screen.
- **UI**: a new "Templates" tab in `WhiteboardsHomeView.tsx` (search,
  Use/Edit/Duplicate/Export/Delete per card); `TemplatePickerDialog.tsx`
  ("New from template") now shows a "Your templates" section above the
  5 built-in ones whenever at least one exists; import reuses
  Excalidraw's own `loadFromBlob` (same function the editor's own
  import already used) then prompts for name/description/category via
  a dedicated dialog.
- **Real, documented gap**: images embedded in an *imported*
  `.excalidraw` file are never carried over to the resulting template —
  there's no `whiteboard_files` source whiteboard id to copy a real
  attachment file from (the imported file's images live only in
  Excalidraw's own in-memory `BinaryFiles` map). `ImportTemplateDialog`
  states this plainly rather than offering a non-functional "keep
  images" choice. See `docs/USER_WHITEBOARD_TEMPLATES.md` "Known Gaps".
- **Real bug found and fixed in a first draft of this slice's own
  Playwright test** (not an app bug): a test asserted a template titled
  "Unrelated Sketch" wouldn't match a search for "planning" — but its
  category defaulted to the select's first option, "Planning," so it
  legitimately matched. Fixed by explicitly selecting a different
  category ("Software") for that template in the test, not by changing
  app behavior.
- **Tests**: 4 new Vitest migration tests (`migration0010.test.ts`), 8
  new Vitest repository tests (`whiteboardRepository.test.ts`'s
  "user-saved templates" describe block), 12 new Vitest
  `templatePrivacyScan.test.ts` tests, 6 new Playwright tests
  (`e2e/userWhiteboardTemplates.spec.ts`) — full save→use→edit→
  duplicate→delete→import loop plus a real network-request audit. Full
  suite after this slice: 63 Vitest files / 703 tests, 144 Playwright
  tests, all passing.
- **Docs**: created `docs/USER_WHITEBOARD_TEMPLATES.md`; updated
  `docs/WHITEBOARD_ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`,
  `docs/FEATURE_ROADMAP.md` (Phase J now "complete, including
  user-saved templates").
- **No Rust source changed this slice**, but this slice did add a new
  migration (0010) — per this session's own standing validation rule,
  `npm run tauri build -- --debug` is run after any migration
  regardless of language, to confirm the packaged app boots and
  migrates a real on-disk database cleanly, not just the Node-based
  migration test harness.

## This session's Slice 11 — Expanded Built-In Whiteboard Template Gallery (commit "Expand NexaNote built-in whiteboard template gallery")

- **15 new templates** added to `src/lib/whiteboard/templates.ts`,
  bringing the built-in gallery from 5 to 20: Project Roadmap, User
  Journey, Business Model Canvas, Organization Chart, Decision Tree,
  Timeline, Weekly Planning, Goal Planning, Study Plan, Product
  Planning, Meeting Agenda, Software Architecture, Pros and Cons,
  Eisenhower Matrix, Customer Persona. Each is a real pre-arranged
  layout (multiple positioned/sized/colored shapes with labels, several
  with connecting arrows), built entirely from the same small set of
  hand-written helper functions (`rect`/`ellipse`/`diamond`/`label`/
  `arrow`) the original 5 templates already established — no new
  pattern, no new dependency, and still zero `@excalidraw/excalidraw`
  import in this file (Excalidraw's own `restore()` fills in every
  unspecified element property when the scene loads).
- **Every template now carries a `category`** (`TemplateCategory`, the
  same `Planning`/`Business`/`Software`/`Education`/`Meetings`/
  `Brainstorming`/`Other` vocabulary user-saved templates already use)
  — the `WhiteboardTemplate` interface gained this required field, and
  all 5 original templates were backfilled (Kanban→Planning,
  SWOT→Business, Retro→Meetings, Mind Map→Brainstorming,
  Flowchart→Software).
- **`TemplatePickerDialog.tsx`** gained a search box (title/description
  substring match) and a category `<select>` filter for the built-in
  section, now that 20 items no longer fit comfortably as a single
  unfiltered list — the "Your templates" (user-saved) section is left
  unfiltered, since it's typically much smaller.
- **Existing test/assertion updates, not new app behavior**: the
  `templates.test.ts` "between 4 and 6" curated-set assertion became a
  precise "is 20" assertion (still real, still asserting genuine
  per-template structure — not loosened); the existing Playwright
  template-count assertion in `e2e/whiteboards.spec.ts` similarly
  updated from a 4–6 range to an exact 20.
- **Tests**: `templates.test.ts`'s existing 5 tests updated in place
  (count assertion, category validity added to the "every template has
  a unique id..." test) — no new Vitest test count change. 4 new
  Playwright tests (`e2e/builtInTemplateGallery.spec.ts`): default
  20-item list with category labels, search-by-title filtering,
  category-filter narrowing (and search+category combining to zero
  matches), and selecting a filtered template still creates a real
  whiteboard from it. Full suite after this slice: 63 Vitest files /
  703 tests (unchanged count — only existing assertions updated), 148
  Playwright tests, all passing.
- **Docs**: updated `docs/WHITEBOARD_ARCHITECTURE.md` ("Templates" +
  new "Template Gallery Expansion" subsection),
  `docs/FEATURE_ROADMAP.md` (Phase J).
- **No Rust changes, no new migration this slice** — `npm run tauri
  build -- --debug` not run, consistent with this session's policy
  (only required after Rust/process/LibreOffice/migration/
  new-native-library changes; this slice is pure TypeScript data +
  one UI component).

## This session's Slice 12 — Editor Tab/Shift+Tab Indentation (commit "Add NexaNote editor Tab/Shift+Tab indentation")

- **Research-first, then scope down honestly**: before writing any
  code, researched `@blocknote/core`'s actual keyboard-shortcut
  extension and found that paragraph/heading/list nesting (Tab/Shift-Tab
  → `editor.nestBlock()`/`unnestBlock()`), table Tab-to-next-cell
  (`prosemirror-tables`' own `goToNextCell`), and even the toolbar
  Increase/Decrease indent buttons (`NestBlockButton`/
  `UnnestBlockButton`, part of `@blocknote/react`'s **default**
  formatting toolbar button set) were **already fully working** with
  zero NexaNote code — `BlockNoteEditor.tsx` never overrides
  `formattingToolbar`, only `slashMenu`/`sideMenu`/`filePanel`. This
  was verified empirically with real Playwright tests, not assumed.
  Set `tabBehavior: "prefer-indent"` (a documented `useCreateBlockNote`
  option) so Tab always indents regardless of toolbar-open state.
- **The one real gap**: `@blocknote/core`'s own `codeBlock` spec has a
  Tab handler, but it only inserts a fixed 2 spaces and has **no
  Shift-Tab outdent at all**. Built a real replacement:
  `src/lib/editor/codeBlockIndentExtension.ts` — a NexaNote
  `BlockNoteExtension` registered via `useCreateBlockNote`'s
  `extensions` option, declaring `runsBefore:
  ["code-block-keyboard-shortcuts"]` (the built-in codeBlock
  extension's exact `key`) so this extension's Tab/Shift-Tab handlers
  run first and short-circuit the built-in one (and the lower-priority
  generic `nestBlock`) whenever the cursor is in a `codeBlock`; every
  other block type falls through untouched.
- **Pure offset math, separated from ProseMirror wiring**: the tricky
  "which lines does this selection touch, what should the new
  selection be after the edit" logic lives in
  `src/lib/editor/codeBlockIndent.ts`'s `indentCodeLines` — a pure
  string-in/string-out function with zero editor dependency, so it has
  real Vitest unit tests (12) without needing a live editor instance.
  A NexaNote code block's text uses literal `"\n"` characters for line
  breaks (confirmed from the built-in's own Enter handler,
  `tr.insertText("\n")`), not per-line nodes — a deliberately
  lower-risk approach than direct ProseMirror position patching per
  line, given this session's standing caution around fragile
  BlockNote/ProseMirror customization (the "callout blocker"
  precedent, see `docs/EDITOR_ARCHITECTURE.md`).
- **Real bug found and fixed while writing the Playwright test, not an
  app bug**: an early draft of the "Shift+Tab outdents" test pressed
  `Home` before `Shift+Tab`, which (for reasons unrelated to this
  extension — most likely a focus interaction with the code block's
  own language-picker header widget) corrupted the captured DOM text
  in the test's assertion. Removing the unnecessary `Home` press (the
  outdent logic operates on whichever line the cursor's raw offset
  falls in, regardless of column, so it was never needed) fixed it;
  the underlying indent/outdent behavior itself was correct throughout
  — confirmed by keeping the assertion and simplifying only the test's
  own key sequence.
- **Tests**: 12 new Vitest tests (`codeBlockIndent.test.ts`), 9 new
  Playwright tests (`e2e/editorIndentation.spec.ts`) — real
  `blockGroup` DOM nesting-depth checks for paragraph/list Tab (not
  just "no crash"), table cell navigation, four code-block
  indent/outdent scenarios including a genuine two-line selection, an
  attachment-focus no-op check, a real network audit. Full suite after
  this slice: 64 Vitest files / 715 tests, 157 Playwright tests, all
  passing.
- **Docs**: created `docs/EDITOR_KEYBOARD_BEHAVIOR.md`; updated
  `docs/EDITOR_ARCHITECTURE.md`, `docs/FEATURE_ROADMAP.md` (new Phase L).
- **No Rust changes, no new migration this slice** — `npm run tauri
  build -- --debug` not run, consistent with this session's policy.

## This session's Slice 13 — Text Alignment (commit "Add NexaNote text alignment")

First slice of the "NEXANOTE EDITOR COMPLETION AND GLOBAL SEARCH"
directive.

- **Research-first again**: confirmed via `node_modules/@blocknote/core`
  source that `defaultProps.textAlignment` (`left`/`center`/`right`/
  `justify`) is already part of every stock block spec NexaNote's
  schema uses directly (`paragraph`/`heading`/list items/`quote`/
  `table`), and that `@blocknote/react`'s `TextAlignButton` (already in
  the **default** formatting toolbar for Left/Center/Right) already
  handles multi-block selections, skips blocks with no `textAlignment`
  prop (code blocks, every attachment block — all `content: "none"` or
  a minimal custom propSchema), and special-cases table cells. Zero new
  schema/logic needed for any of that.
- **The one real gap**: `getFormattingToolbarItems` wires up
  Left/Center/Right but omits the fourth `TextAlignButton` variant,
  Justify. `src/components/editor/NexaNoteFormattingToolbar.tsx`
  renders BlockNote's own default item list and splices in a Justify
  button — reusing the exact same component, not a reimplementation.
  Wired via `formattingToolbar={false}` + `FormattingToolbarController`
  render-prop override on `BlockNoteEditor.tsx` (same pattern already
  used for the side menu).
- **Real codec validation added**: `sanitizeTextAlignment`
  (`src/lib/pageContentCodec.ts`) clamps any invalid persisted
  `textAlignment` value back to `left` at save time — applied to every
  block's own props and, separately, to each table cell's props inside
  `sanitizeTableContent`. Real defense-in-depth, not an assumption that
  BlockNote itself would reject a bad value.
- **HTML export fidelity added**: `pageToHtml` now renders a real
  `text-align` inline style for non-default, valid alignment — omitted
  entirely for `left`/invalid (matching BlockNote's own `renderHTML`
  convention of never emitting a style for the default).
- **Real test-writing friction, resolved, not routed around**: an early
  Playwright "unrelated attachment block" test kept timing out or
  losing typed text — traced to (a) WebKit resolving the *default*,
  unstyled `text-align: left` to the computed value `"start"`, not the
  literal string `"left"`, so an assertion checking for `"left"` needed
  to become "no inline style is present" instead; and (b) ProseMirror's
  own transaction-grouping window merging a fast automated
  type-then-click sequence into one undo step (fixed with a real
  700ms pause before the toolbar click, explained inline as a real
  editor behavior, not a hack); and (c) `Enter` immediately after a
  content:`"none"` attachment block landing the cursor somewhere
  unpredictable for subsequent typing — resolved by testing "the
  attachment block has no alignment control that could apply to it" as
  its own independent, robust assertion instead of chaining two blocks'
  interactions together in one fragile flow.
- **Tests**: 6 new Vitest tests (`exportBlocks.test.ts`), 10 new Vitest
  tests (`pageContentCodec.test.ts`), 8 new Playwright tests
  (`e2e/textAlignment.spec.ts`). Full suite after this slice: 64 Vitest
  files / 731 tests, 165 Playwright tests, all passing.
- **Docs**: created `docs/EDITOR_TEXT_ALIGNMENT.md`; updated
  `docs/EDITOR_ARCHITECTURE.md` ("Formatting and Link Toolbars", now
  honestly describing the Justify customization instead of claiming
  "no customization was needed"), `docs/FEATURE_ROADMAP.md` (new
  Phase M).
- **No Rust changes, no new migration this slice** — `npm run tauri
  build -- --debug` not run, consistent with policy.

## This session's Slice 14 — Page Content-Column Positioning (commit "Add NexaNote content positioning")

- **Real, pre-existing inconsistency found and fixed**: only
  `BlockNoteEditor.tsx`'s own private wrapper ever applied the
  `pageWidth` preference's max-width — the breadcrumb/title/metadata
  rendered by `PageView.tsx` above it always spanned the full
  available width regardless. `src/components/layout/PageContentColumn.tsx`
  is now the single shared component both render inside, so they
  cannot drift apart again.
- **New `contentPosition: "centered" | "left"` preference** (default
  `"centered"`, matching prior behavior) on the existing versioned
  `WorkspacePreferences` record — same `localStorage`-only pattern
  every other field uses, same per-field validation fallback.
  `pageWidth === "full"` ignores it entirely.
- **`PageContentColumn` forwards its ref** (`forwardRef`) so
  `BlockNoteEditor.tsx` can attach `editorContainerRef` directly to it
  (needed for the `spellcheck` attribute fix) without an extra
  wrapping `<div>` — this preserved the exact prior DOM nesting depth
  once discovered to matter (see next bullet).
- **Real regression found and fixed while running the full Playwright
  suite** (not caught by typecheck/lint/unit tests): an existing test,
  `e2e/blockInteractions.spec.ts`'s "page-width toggle" test, asserts
  CSS directly on `[data-testid=blocknote-editor]`'s *immediate DOM
  parent*. My first refactor added an extra wrapping `<div
  ref={editorContainerRef}>` inside `PageContentColumn`, pushing the
  real max-width-bearing element one level further up than that
  test's `.locator("..")` (one level) expected. Fixed by forwarding
  the ref through `PageContentColumn` itself instead of adding a
  child wrapper — restores the original one-level DOM structure
  exactly, and is arguably cleaner code besides.
- **Tests**: 3 new Vitest tests (`workspacePreferences.test.ts`), 2
  new Vitest tests (`workspacePreferencesStore.test.ts`), 8 new
  Playwright tests (`e2e/contentPositioning.spec.ts` — real
  bounding-box comparisons, not just "no crash"). Full suite after
  this slice: 64 Vitest files / 736 tests, 173 Playwright tests, all
  passing (including the previously-broken-then-fixed
  `blockInteractions.spec.ts` test).
- **Docs**: created `docs/CONTENT_POSITIONING.md`; updated
  `docs/WORKSPACE_PREFERENCES.md`, `docs/FEATURE_ROADMAP.md` (new
  Phase N).
- **No Rust changes, no new migration this slice.**

## This session's Slice 15 — Focus Mode (commit "Add NexaNote focus mode")

- **Design decision**: rather than hiding-then-restoring
  `sidebarCollapsed`/`rightPanelCollapsed`, `AppShell.tsx` just
  conditionally skips rendering `<Sidebar>`/`<RightContextPanel>`
  while `focusMode` is true — neither's own state is ever read or
  mutated, so there is no restore bookkeeping that could drift.
- **Real bug found and fixed via a failing Playwright test** (not
  hypothetical): "Escape closes an open dialog first, without exiting
  Focus Mode on the same keypress" initially failed — both things
  happened on one keypress. Root cause: the Escape-priority guard used
  a bubble-phase `window` listener, but every existing dialog
  (`SidePanel`, etc.) listens on `document` in the bubble phase, and
  `document` listeners fire *before* `window` listeners during bubble
  (window sits above document in the propagation chain) — so my
  handler ran *after* the dialog had already closed and removed
  itself from the DOM, and the `[role="dialog"]` guard found nothing.
  Fixed by switching to `{ capture: true }`, which runs before every
  bubble-phase listener anywhere.
- **Tests**: 5 new Vitest tests (`uiStore.test.ts`), 10 new Playwright
  tests (`e2e/focusMode.spec.ts`). Full suite after this slice: 65
  Vitest files / 741 tests, 183 Playwright tests, all passing.
- **Docs**: created `docs/FOCUS_AND_READING_MODE.md` (will gain a
  "Reading Mode" section when that phase lands); updated
  `docs/FEATURE_ROADMAP.md` (new Phase O).
- **No Rust changes, no new migration this slice.**

## This session's Slice 16 — Reading Mode (commit "Add NexaNote reading mode")

- **Verified BlockNote's `editable` prop first**: `BlockNoteView`'s
  `editable` sets `editor.isEditable`, and `SideMenu`/
  `SuggestionMenu`/`TableHandles`/`Placeholder` all already gate
  themselves on it at the core-extension level — confirmed by reading
  the source before writing code, same discipline as the Tab
  indentation and text alignment phases. `editable={false}` also makes
  the real DOM `contenteditable` attribute `"false"`, which is what
  actually blocks typing/deletion/drag-and-drop at the browser level.
  NexaNote's own code additionally skips rendering the three
  controllers entirely (defense-in-depth, not strictly required).
- **Real, working link-click-to-open**: contenteditable regions
  suppress anchor-click navigation, so links have always rendered
  inert while editing. In Reading Mode (not contenteditable), a click
  handler calls `@tauri-apps/plugin-opener`'s `openUrl` — no new
  capability needed, since `opener:default` was already granted
  (Reveal-in-Finder/Open-externally) and the npm package was already a
  direct dependency, just never used from the frontend before.
- **Real bug found and fixed via a failing Playwright test**: the
  link-click assertion initially read
  `window.__nexanoteOpenedUrls` immediately after the click and got an
  empty array — `import("@tauri-apps/plugin-opener")` is a genuine
  async module load. Fixed with `expect(async () => {...}).toPass()`
  polling instead of a synchronous read.
- **Escape priority hook renamed and extended**:
  `useFocusModeKeyboardShortcut.ts` became
  `useViewModeKeyboardShortcuts.ts`, now handling both modes' Escape
  exit (Reading Mode first if both active) via the same capture-phase
  guard established in the Focus Mode slice.
- **Tests**: 3 new Vitest tests (`uiStore.test.ts`), 10 new Playwright
  tests (`e2e/readingMode.spec.ts`). Full suite after this slice: 65
  Vitest files / 744 tests, 193 Playwright tests, all passing.
- **Docs**: completed the "Reading Mode" section of
  `docs/FOCUS_AND_READING_MODE.md`; updated `docs/SECURITY.md` (new
  capability-change entry — none added, using existing opener grant),
  `docs/FEATURE_ROADMAP.md` (new Phase P).
- **No Rust changes, no new migration this slice.**

## Prior session's slices (whiteboard product flow completion — for context, not re-done)

The rest of this section (through "Slice 8 — Built-in templates")
documents the *previous* session's whiteboard work, already committed
before this session began. Left as-is for historical reference — do
not re-implement any of it.

## Slice 1 — Whiteboard Trash UI (commit `a12eb07`)

`WhiteboardRepository` already had `listTrashedWhiteboards`/
`restoreFromTrash`/`deletePermanently` from the core slice — this only
added the UI: a `Boards`/`Trash` tab pair on `WhiteboardsHomeView`
(`role="tablist"`/`"tab"`/`"tabpanel"`), a `TrashedWhiteboardCard` with
Restore and Delete-permanently (behind a real `ConfirmationDialog`,
`role="alertdialog"`), and empty-state handling for both tabs.

- **Tests**: Playwright coverage for the empty state, listing a
  trashed whiteboard, restore, and permanent delete requiring
  confirmation.
- **Gates**: typecheck/lint/fmt/clippy clean; full suite green.

## Slice 2 — Theme integration (commit `fa64fa8`)

`WhiteboardEditorView` reads `useThemeStore((s) => s.resolved)` — the
same value every other themed surface in the app already uses — and
passes it straight through as `<Excalidraw theme={...}>`. No second
theme source of truth: nothing here reads `localStorage` or
`matchMedia` independently.

- **Tests**: a Playwright test toggling the app's theme in Settings
  while a whiteboard editor is open, asserting the canvas follows live
  without a reload.

## Slice 3 — Export/import (commit `f1df9b1`)

`src/lib/whiteboard/whiteboardExportImport.ts`: export as `.excalidraw`
JSON (`serializeAsJSON(..., "local")`), PNG and SVG (`exportToBlob`/
`exportToSvg`), all via a `Blob` + `<a download>` object-URL pattern —
no Tauri `dialog`/`fs` capability added. Import via `loadFromBlob`
(Excalidraw's own schema validation/normalization), with typed
`too_large`/`invalid`/`success` results.

- **Real bug found and fixed**: `WhiteboardEditorView.tsx` (eagerly
  imported by `AppRoutes.tsx`) initially imported this module and
  `CaptureUpdateAction` statically, defeating `WhiteboardCanvas`'s
  `React.lazy()` guarantee and breaking Vitest (`roughjs/bin/rough`
  resolution error, since Node/Vitest's ESM resolution is stricter than
  a real browser's). Fixed by converting to dynamic
  `await import(...)` inside the handler functions.
- **Tests**: 3 Playwright tests reading back real downloaded file
  content (`.excalidraw`, PNG, SVG) and real import (valid + corrupt
  file).

## Slice 4 — Page links (commit `7676b50`)

An element can link to an existing NexaNote page via
`nexanote://page/<uuid>` stored on the element's own `.link` field
(`src/lib/whiteboard/pageLink.ts`), selected through
`PageLinkPickerDialog` (titles only, never raw UUIDs). `onLinkOpen`
always calls `event.preventDefault()`; only a recognized internal link
navigates (`flush()` first, then `navigate`) — any external URL or
unsafe scheme (`javascript:`, `file:`) is never auto-opened.

- **Real bug found and fixed**: reading
  `ExcalidrawImperativeAPI.getAppState().selectedElementIds` fresh at
  the moment an external (non-canvas) toolbar button is clicked
  reliably returned an empty object, even with an element visibly
  selected — clicking outside Excalidraw's own DOM appears to clear its
  internal selection before the external handler runs. Fixed by
  tracking selection reactively via the existing `onChange` callback
  into a ref, read from the ref instead of querying the API fresh.
- **Also found**: a Playwright bounding-box staleness bug (capturing
  `canvas.boundingBox()` after a layout-shifting alert appears computes
  stale coordinates for the next mouse action) — fixed by capturing the
  box once, before any layout-shifting interaction.
- **Tests**: `src/lib/whiteboard/__tests__/pageLink.test.ts` (5 unit
  tests, deliberately its own dependency-free module so a plain Vitest
  test never pulls in Excalidraw's runtime), 1 Playwright test.

## Slice 5 — Attachment-backed local images (commit `0df7587`)

Excalidraw's own `serializeAsJSON(..., "database")` strips `files`
entirely by design — a pasted/dropped image would previously vanish on
reload. Migration `0008_whiteboard_files` adds a small
`whiteboard_files` table: `(whiteboard_id, file_id) -> relative_path`
(plus mime/size/hash/dimensions). `persistWhiteboardImageFile` invokes
the same Rust `import_attachment_from_bytes` command every other
attachment uses (shared hashing/validation/dedup), bypassing
`attachmentService.ts` since that module requires a `pageId`.
`loadWhiteboardFiles` resolves stored files back into
`initialData.files` via `resolveAttachmentDisplayUrl` (the same
`convertFileSrc` mechanism `ImageBlock.tsx` uses).

- **Deliberately not done**: widening the existing page-owned
  `attachments` table to also accept a whiteboard owner — a
  dedicated small additive table was judged lower-risk than loosening
  an already-shipped, heavily-tested table's constraints.
- **Tests**: 7 new migration tests, repository save/list/upsert/cascade
  tests, 1 Playwright test (real clipboard-pasted image surviving a
  full editor unmount/remount).

## Slice 6 — Embedded whiteboard block (commit `4845c82`)

A new `whiteboardNote` block (`content: "none"`, slash menu:
"Whiteboard") stores only a `whiteboardId` prop — never renders
Excalidraw inline. Before attachment: **Create new whiteboard** /
**Choose existing…** (`WhiteboardPickerDialog`, titles only). After:
a lightweight static preview card opening the real, already-lazy
full editor on click, plus **Change whiteboard**.
`WhiteboardRepository.linkPageWhiteboard` records the link in
`page_whiteboards` (migration 0007) as a reverse index only — the
block's own prop drives rendering.

- **Tests**: `e2e/whiteboardBlock.spec.ts` (2 Playwright tests): slash
  menu insert → create → open real editor; a second block on the same
  page choosing the first block's whiteboard instead of duplicating.

## Slice 7 — Thumbnails (commit `89b6dd7`)

Migration `0009_whiteboard_thumbnails` adds a nullable
`thumbnail_data_url TEXT` column (plain `ADD COLUMN`, no rebuild).
`src/lib/whiteboard/whiteboardThumbnail.ts` renders a small PNG via
Excalidraw's own `exportToBlob` (`maxWidthOrHeight: 320`), read back as
a data URL via `FileReader`. Generation is awaited before the explicit
"Back to Whiteboards" navigation (guaranteeing the home screen's next
fetch sees it fresh) with a best-effort fallback on unmount for other
exit paths. Replaces the fixed icon on home-screen cards (Boards and
Trash) and the embedded block's preview.

- **Real, reproducible Playwright finding**: a force-clicked tool-select
  immediately after a freshly-mounted whiteboard canvas can silently
  fail to register the following mouse-drag as a real element —
  `getSceneElements()` comes back empty even though the "Saved"
  indicator still appears (an unrelated `appState` change is enough to
  trigger a save). Traced empirically (not theoretically) across
  several isolated repro attempts; a real, non-forced click anywhere in
  the toolbar first reliably avoids it. Documented in
  `docs/WHITEBOARD_ARCHITECTURE.md` "Thumbnails" so future tests reuse
  the same warm-up pattern instead of rediscovering it.
- **Tests**: 3 new migration tests, repository store/retrieve/
  not-found/`updated_at`-unchanged tests, 2 Playwright tests (real PNG
  data URL after drawing + navigating away; fixed icon preserved for an
  untouched whiteboard).

## Slice 8 — Built-in templates (commit `12d51a4`)

`src/lib/whiteboard/templates.ts`: exactly 5 curated templates (Kanban
Board, SWOT Analysis, Retrospective, Mind Map, Flowchart Starter) —
deliberately not a rushed 20-item gallery, per the directive's explicit
instruction. Each is a real pre-arranged layout (columns/quadrants/
connected shapes with labels), built as plain data with no
`@excalidraw/excalidraw` dependency at all — Excalidraw's own
`restore()` (already called internally whenever any scene loads) fills
in every element property not specified. Picking one creates an
ordinary new whiteboard (`is_template = 0`) via the existing
`createWhiteboard(title, sceneJson)`, not a reference to a template
row — `is_template`/`template_category` remain reserved for a possible
future "save my own board as a template" feature.

- **Tests**: `src/lib/whiteboard/__tests__/templates.test.ts` (5 tests
  — count between 4–6, unique ids, valid sceneJson with >1 element,
  unique element ids, positive dimensions), 2 repository round-trip
  tests, 1 Playwright test (picker lists 4–6 items, selecting one opens
  the real editor).

## Validation gate after this session's Slice 16 (Reading Mode)

- `npx vitest run`: **65 test files, 744 tests, all passing** (741
  prior + 3 new Reading Mode tests in `uiStore.test.ts`).
- `npx playwright test`: **193 tests, all passing** (183 prior + 10
  new `e2e/readingMode.spec.ts` tests) — including a real async-timing
  bug found and fixed during this slice (see detail section above).
- `npm run lint`: clean.
- `npx tsc --noEmit`: clean.
- `cargo fmt --check` / `cargo clippy` / `cargo test`: unchanged from
  Slice 10 (157 passing) — no Rust code touched this slice.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **not run this slice** — no Rust/
  process/LibreOffice/migration/new-native-library change occurred,
  matching stated policy.

## Validation gate after this session's Slice 17 (Find and Replace)

- `npx vitest run`: **66 test files, 762 tests, all passing** (744
  prior + 18 new `findReplace.test.ts` tests, full Turkish Unicode
  coverage).
- `npx playwright test`: **210 tests, all passing** (193 prior + 17
  new `e2e/findAndReplace.spec.ts` tests) — three real test-authoring
  bugs found and fixed while getting this spec green (see commit 17
  detail above): `getByLabel("Find")` substring-ambiguity, a missing
  editor-focus click before a slash command, and a keyboard-only
  selection sequence that didn't reliably trigger BlockNote's
  formatting toolbar (fixed with a real mouse-drag selection). No bug
  was found in the feature implementation itself.
- `npm run lint`: clean.
- `npx tsc --noEmit`: clean.
- `cargo fmt --check` / `cargo clippy --all-targets --all-features -- -D
  warnings` / `cargo test`: **157 passing**, unchanged — no Rust code
  touched this slice.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **not run this slice** — no Rust/
  process/LibreOffice/migration/new-native-library change occurred,
  matching stated policy.

## Validation gate after this session's Slice 18 (Table of Contents)

- `npx vitest run`: **68 test files, 778 tests, all passing** (762
  prior + 8 new `tableOfContents.test.ts` tests).
- `npx playwright test`: **236 tests, all passing** (223 prior + 13
  new `e2e/tableOfContents.spec.ts` tests). No real app bug found this
  slice — one test-authoring fix (a `locator("h1")` strict-mode
  ambiguity against the app's own page-title heading, fixed by scoping
  to `[data-content-type="heading"]`).
- `npm run lint`: clean.
- `npx tsc --noEmit`: clean.
- `cargo fmt --check` / `cargo clippy --all-targets --all-features -- -D
  warnings` / `cargo test`: **157 passing**, unchanged — no Rust code
  touched this slice.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **not run this slice** — no Rust/
  process/LibreOffice/migration/new-native-library change occurred,
  matching stated policy.

## Validation gate after this session's Slice 19 (Page Metrics)

- `npx vitest run`: **69 test files, 796 tests, all passing** (778
  prior + 18 new `pageMetrics.test.ts` tests).
- `npx playwright test`: **239 tests, all passing** (236 prior + 8 new
  `e2e/pageMetrics.spec.ts` tests). No real app bug found this slice —
  all 8 tests passed on the first run.
- `npm run lint`: clean.
- `npx tsc --noEmit`: clean.
- `cargo fmt --check` / `cargo clippy --all-targets --all-features -- -D
  warnings` / `cargo test`: **157 passing**, unchanged — no Rust code
  touched this slice.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **not run this slice** — no Rust/
  process/LibreOffice/migration/new-native-library change occurred,
  matching stated policy.

## Validation gate after this session's Slice 20 (Page to PDF Export)

- `npx vitest run`: **70 test files, 811 tests, all passing** (796
  prior + 15 new `pdfDrawPlan.test.ts` tests). One existing test
  (`PageExportMenu.test.tsx`'s format-list assertion) updated to
  expect PDF now being offered.
- `npx playwright test`: **[corrected — see the audit note below;
  the real count at this commit was 233, not 241]** all passing (231
  prior + 2 new PDF-specific tests, plus a fix for a pre-existing
  `getByLabel("Export page")` substring ambiguity against the menu's
  own `aria-label="Export page as"`).
- `cargo test`: **172 passing** (157 prior + 16 new
  `page_to_pdf.rs` tests, including the bullet-glyph regression test).
- `cargo fmt --check` / `cargo clippy --all-targets --all-features -- -D
  warnings`: clean.
- `npm run lint` / `npx tsc --noEmit`: clean.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **run twice this slice** (Rust
  changed) — both a real `.app` bundle and `.dmg` produced
  successfully.
- **Real PDF generated, written to disk, and independently verified**
  (beyond the Rust unit tests' own `Document::load_mem` reopening):
  `file` (libmagic) reported "PDF document, version 1.5, N pages";
  `qlmanage -t` (macOS's real QuickLook/PDFKit engine) rendered it to
  an image, which is how both real bugs below were actually found —
  neither was caught by the reopen-and-assert-structure unit tests
  alone.
- **Two real bugs found and fixed this slice** (see
  `docs/PAGE_TO_PDF_EXPORT.md` "Real Bugs Found and Fixed via Visual
  Inspection" for the full account): a bullet glyph rendering as `?`
  (missing cp1252 0x80-0x9F symbol mappings), and every non-ASCII
  character rendering as UTF-8-replacement mojibake (the content
  stream was a Rust `String`, and WinAnsi-encoded bytes aren't valid
  UTF-8 alone — `String::from_utf8_lossy` was silently corrupting
  them; fixed by switching the content buffer to `Vec<u8>`).

## Validation gate after this session's Slice 21 (Page to DOCX Export)

- `npx vitest run`: **69 test files, 803 tests, all passing**,
  unchanged in count from Slice 20 (no new frontend unit tests needed
  — the draw plan was reused as-is; one existing test,
  `PageExportMenu.test.tsx`'s format-list assertion, updated to expect
  a sixth format).
- `npx playwright test`: **[corrected — see the audit note below; the
  real count at this commit was 234, not 241]** all passing (233
  prior [after the format-count test in `pageExport.spec.ts` was
  updated for six formats] + 1 new DOCX-specific test).
- `cargo test`: **184 passing** (172 prior + 12 new `page_to_docx.rs`
  tests).
- `cargo fmt --check` / `cargo clippy --all-targets --all-features -- -D
  warnings`: clean.
- `npm run lint` / `npx tsc --noEmit`: clean.
- `npm run build`: succeeded.
- `npm run tauri build -- --debug`: **run this slice** (Rust changed)
  — a real `.app` bundle and `.dmg` produced successfully.
- **Real DOCX generated, written to disk, and independently
  verified** (beyond the Rust unit tests' own `zip::ZipArchive`
  reopening): `file` (libmagic) reported "Microsoft Word 2007+";
  `textutil -convert txt` (macOS's own, real DOCX importer — Apple's
  code, unrelated to this implementation) correctly extracted every
  piece of content, including exact Turkish text with no substitution
  needed; `qlmanage -t` confirmed visual formatting (bold headings,
  real bullet/number/checkbox glyphs, italic quote, monospace code, a
  real blue underlined hyperlink, a bordered table). No real app bug
  found this slice (unlike PDF export's two) — the only test-level fix
  needed was an assertion checking for a literal apostrophe that
  `escape_xml` legitimately rewrites to `&apos;`.

## Explicitly NOT started yet this session

Per the "NEXANOTE EDITOR COMPLETION AND GLOBAL SEARCH" directive's own
strict priority order — each is a real, separate vertical slice, not
started, not stubbed. **Text alignment, content positioning, focus
mode, reading mode, find and replace, table of contents, page
metrics, Page-to-PDF export, and Page-to-DOCX export (Phases 1-9 of
the new directive) are now complete** — FTS5 search foundation, global
search UI, Cmd+K command palette, and the final regression audit
(Phases 10-14 of the new directive) all remain. From the prior
directive, DOC/DOCX-to-PDF (blocked, a completely different feature —
LibreOffice-based conversion *from* an uploaded DOC/DOCX file *to*
PDF, not this session's page export) also still remains:

- DOC/DOCX-to-PDF (Phase 9) — **blocked for real verification**:
  `/Applications/LibreOffice.app` does not exist on this machine
  (re-confirmed via this session's own real detection code, not just
  `ls`/`which`), so implementing conversion without ever generating
  and validating a real local PDF would violate this session's own
  explicit reporting rule. Revisit if/when LibreOffice becomes
  available on the build machine, or build with an honest "not
  verified in this environment" caveat if attempted anyway. The
  self-test's own conversion invocation in `libreoffice.rs` is already
  the correct template to extend from. **Deliberately skipped in
  priority order** to reach Phase 10 (below), which was not blocked.
- Page-to-PDF and Page-to-DOCX (originally scoped in the prior
  directive's Phase 11) are both now implemented — see
  `docs/PAGE_TO_PDF_EXPORT.md` and `docs/PAGE_TO_DOCX_EXPORT.md`.
- FTS5 search foundation, global search UI, Cmd+K command palette (new
  directive Phases 10-13) — not started.
- Final integration/regression audit (new directive Phase 14) —
  explicitly gated on every prior phase being complete first.

Do not re-attempt the custom callout block — see
`docs/EDITOR_ARCHITECTURE.md`/`docs/EDITOR_FEATURE_AUDIT.md` for the
documented, reproducible cursor-position regression that caused two
prior reverts.

## Playwright count audit (2026-07-20): "241" was a documentation error, not a real regression

A follow-up directive flagged that this file claimed **241** Playwright
tests after Slices 20-21 (Page-to-PDF/DOCX export), while the real,
freshly-run count at the start of the whiteboard-overhaul directive
was **234** — a discrepancy of 7. Investigated rather than assumed
harmless, per that directive's own instructions:

- `git diff --name-status 424fa66..HEAD -- 'e2e/*.spec.ts'
  'playwright.config.*'` — **zero changes** to any Playwright spec file
  or the Playwright config between the DOCX-export commit (where "241"
  was written) and the current HEAD (three whiteboard-framework
  commits later, which only touched Vitest `.test.ts` files). Since
  the e2e file set is byte-for-byte identical across that entire
  range, the real count at `424fa66` was necessarily *also* 234 — it
  cannot have been 241 and silently dropped to 234 with no e2e file
  ever changing.
- Reconstructed the real historical counts from real, verified `git
  show <rev>:<path> | grep -c` test counts (read-only — no working-tree
  checkout of a historical commit was used) rather than trusting the
  prose arithmetic previously written into this file: `pageExport.spec.ts`
  genuinely grew 7 → 9 tests across the Page Metrics → Page-to-PDF
  commits (+2, matching the "2 new PDF-specific tests" claim) and 9 → 10
  tests across Page-to-PDF → Page-to-DOCX (+1, matching the "1 new
  DOCX-specific test" claim) — both real, correct, and already
  accounted for. The actual running total at `a76741c` (PDF export)
  was **233**, and at `424fa66` (DOCX export) was **234** — the "241"
  figure written into both of those slices' validation-gate entries was
  a copy-paste/arithmetic transcription error made while writing this
  file, not a number ever actually printed by a real `npx playwright
  test` run, and not a count that later regressed.
- **Conclusion: "the earlier count was inaccurate."** No test file was
  deleted, renamed, consolidated, or skipped; no assertion was removed;
  no conditional test registration or Playwright config change
  affected discovery. The real, currently-passing count is **234**,
  confirmed via `npx playwright test --list` (`Total: 234 tests in 31
  files`) and a full `npx playwright test` run (`234 passed`) at the
  start of this directive. No restoration action is needed — there is
  no lost coverage to restore. The two affected validation-gate entries
  above (Slices 20 and 21) have been corrected in place rather than
  left misleading for a future session.
- **Process takeaway**: going forward, validation-gate entries in this
  file should quote the exact number a real command printed, not a
  hand-computed "prior + new" sum — the sum is useful context but must
  never replace copying the real observed total.

## New directive: "NEXANOTE WHITEBOARD QUALITY OVERHAUL" (2026-07-20)

A new, separate directive issued after the "NEXANOTE EDITOR COMPLETION
AND GLOBAL SEARCH" directive above was paused with Phases 1-9 complete
(FTS5 search foundation, global search UI, Cmd+K command palette, and
the final regression audit from that directive remain **not started**
— see "Explicitly NOT started yet this session" above, still accurate).
This new directive is a 14-phase whiteboard visual-quality overhaul:
the app's whiteboard *mechanics* (autosave, trash/restore, export/
import, local images, page links, thumbnails, user-saved templates)
are all real and working — this directive is entirely about the
*visual/content quality* of the 20 built-in templates and the
template-picker experience, per real user feedback that they "do not
feel visually polished, professional, customizable, or comparable to
Miro templates."

Baseline re-verified at the start of this directive: HEAD `424fa66`,
clean tree, no remote, 803 Vitest tests / 234 Playwright tests / 184
Rust tests, typecheck/lint/`cargo fmt`/`cargo clippy`/build all clean
— matched exactly.

### Phase 1 — Whiteboard Product Audit — **complete**

A real, code-level and visual audit (`docs/WHITEBOARD_QUALITY_AUDIT.md`)
— read `templates.ts` and `TemplatePickerDialog.tsx` in full, and
rendered several real templates in the running app. Eight concrete,
file/line-referenced findings: no visual preview in the template
picker at all (not just "poor thumbnails" — there is currently no
thumbnail there whatsoever); every template hand-picking ad hoc font
sizes/colors with no shared scale; placeholder-only content in several
templates (`"Idea 1"`, `"Sub-goal 1"`, empty cards); only one level of
visual hierarchy; uniform connector styling regardless of semantic
meaning; uneven spacing; no template-level customization; export/theme
inheriting the same content weaknesses.

### Phase 2 — Whiteboard Design Token System — **complete**
### Phase 3 — Professional Template Component System — **complete**

Commits: "Add NexaNote whiteboard design system" (`63d71ba`), "Add
NexaNote whiteboard template framework" (`5f022bc`). See
`docs/WHITEBOARD_DESIGN_SYSTEM.md` and
`docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md` for full detail: typed
typography/spacing/shape-preset/connector-preset/color-family tokens
(10 color families, each real-WCAG-contrast-verified by a computed
-ratio unit test that caught and fixed three real accessibility
failures during authoring), and a 19-function component library
(`createCard`, `createColumn`, `createMatrix`, `createTimeline`,
`createPersonaCard`, `createConnector`/`bindConnector`, layout
helpers, ...) using real Excalidraw bound-text relationships
(`containerId`/`boundElements`) instead of the original templates'
free-floating-text-on-top-of-a-shape pattern. A `validateScene`
structural validator (duplicate ids, invalid/orphaned bindings, empty
labels, out-of-bounds elements, near-duplicate overlapping shapes)
backs every template going forward.

### Phase 4 — Redesign All Built-in Templates — **complete**

Committed as "Redesign NexaNote whiteboard templates" (`71e9bde`).
All 20 built-in templates rewritten on the new component library —
real example content (no more `"Idea 1"`/empty cards), consistent
hierarchy, semantic connector styling, and every one of the
directive's specific per-template "must include" requirements (Kanban
WIP hints/priority badges/owner/due-date, SWOT prompt questions,
User Journey's emotional curve, Business Model Canvas's 9 classic
sections, Software Architecture's trust boundary + legend, and so on
for all 20) — each verified by a dedicated content-assertion test in
the expanded `templates.test.ts` (25 tests total: structural
validation across all 20 templates, a no-generic-placeholder check,
and one specific-content test per template).

**Three real bugs found and fixed by actually rendering redesigned
templates in the running app** (caught by visual inspection, not by
any unit test — see `docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md` "Real Bugs
Found and Fixed via Rendering the Templates" for the full account):
free text elements with no `width`/`height` rendering as unreadably
tiny wrapped slivers (Excalidraw only auto-measures text created
through its own live UI, not text loaded from static JSON); long body
text overflowing past its card's right edge (fixed with a real
word-wrap helper, `createWrappedText`); a large section container's
title rendering vertically centered in the middle of the box,
colliding with content placed inside it (fixed with an explicit
`titlePosition: "top-left"` option on `createCard`).

### Phase 5 — Template Customization Panel — **complete**

About to commit as "Add NexaNote whiteboard customization." Full
design/implementation/testing account in
[WHITEBOARD_CUSTOMIZATION.md](WHITEBOARD_CUSTOMIZATION.md). Summary:
a versioned `customData`-based metadata tag identifies template-authored
elements safely (never touches untagged user content); 7 curated,
WCAG-contrast-tested style presets; 3 explicit scopes (selection/
template/whole-scene); Apply and Reset are each one action and one
real undo step; a "Reset template styling" action gated behind
confirmation for broad scopes.

**A real bug was found and fixed, not just tested around**: restyled
elements weren't having their Excalidraw `version`/`versionNonce`
bumped, so Excalidraw's own undo history had nothing real to diff
against — Cmd+Z emptied the undo stack without visually reverting
anything. Caught by a real Playwright test exercising the live undo
shortcut (`e2e/whiteboardCustomization.spec.ts`, "Apply is one undo
step"), not by any of the passing unit tests, since the pure
`applyCustomization`/`resetTemplateStyling` logic never touches
Excalidraw's history module at all. Fixed at the
`WhiteboardEditorView.tsx` integration boundary using Excalidraw's own
exported `bumpVersion()` helper — see WHITEBOARD_CUSTOMIZATION.md's
"Apply and Reset are each one action, one undo step" section for the
full root-cause account. The same latent bug was found and fixed in
the pre-existing "Link to page" flow while investigating.

New files: `src/lib/whiteboard/templateMetadata.ts`,
`src/lib/whiteboard/customizationPresets.ts`,
`src/lib/whiteboard/applyCustomization.ts`,
`src/components/whiteboard/WhiteboardCustomizationPanel.tsx`,
`e2e/whiteboardCustomization.spec.ts`, plus 3 new Vitest files
(35 new unit tests) and one new test added to `templates.test.ts`
verifying every template's shapes/connectors carry real, readable
metadata (27 tests in that file total). Full validation gate passing:
`tsc --noEmit`, `eslint .`, `cargo fmt --check` (no Rust changes this
phase), Vitest (924/924), Playwright (240/240).

### Phase 6 — Smart Layout and Spacing Tools — **complete**

About to commit as "Add NexaNote whiteboard layout tools." Full
account in [WHITEBOARD_LAYOUT_TOOLS.md](WHITEBOARD_LAYOUT_TOOLS.md).
Summary: align (6 directions), distribute (horizontal/vertical, equal
gaps), match width/height, stack (horizontal/vertical), arrange grid
(configurable columns), Tidy Selection (one-click, preserves reading
order), and diagram auto-layout (real graph layering by arrow
connections, top-to-bottom/left-to-right, with an explicit refusal —
not a best-effort guess — for cycles or connectors unbound to a
selected shape). Every action commits as one real undo step via the
same `bumpVersion()`-aware `commitSceneTransform()` helper the
customization feature established (renamed from `commitCustomization`
now that it's shared).

**A real connector-detachment bug was found and fixed proactively**
(anticipated from the customization phase's undo lesson, then verified
by a dedicated test, not discovered by accident this time): bulk
repositioning shapes via `updateScene()` does not make Excalidraw
re-derive a bound arrow's rendered geometry from its binding — the
arrow would otherwise visually detach and stay at its old position
even though its `startBinding`/`endBinding` IDs are still "correct."
`reattachConnectors()` explicitly recomputes bound-arrow geometry
whenever a layout function moves a shape, verified by dedicated tests
in `layoutTools.test.ts`.

**A real, unrelated e2e-harness gap was found while building the new
spec**: Excalidraw's own floating style panel (shown while a drawing
tool is active) intercepts synthetic pointer events over the left
portion of the canvas, silently producing no element when a test
"draws" there — the existing `whiteboards.spec.ts` draw tests never
noticed because they only check for the "Saved" indicator, never the
actual drawn element count. Full account, and the workaround (draw in
the canvas's clear right/lower area), in
WHITEBOARD_LAYOUT_TOOLS.md's "Testing" section.

**A real, pre-existing template gap was found (not this phase's to
fix)**: none of the 20 built-in templates' connectors use real
Excalidraw bindings — `templates.ts` never calls the already-exported
`bindConnector()` helper. Diagram auto-layout is fully functional for
a user's own hand-connected shapes today, just not demonstrable
against a built-in template until Phase 8 (connector improvements)
addresses this.

New file: `src/lib/whiteboard/layoutTools.ts` (25 new Vitest tests),
`src/components/whiteboard/WhiteboardLayoutPanel.tsx`,
`e2e/whiteboardLayoutTools.spec.ts` (6 tests). Full validation gate
passing: `tsc --noEmit`, `eslint .`, `cargo fmt --check` (no Rust
changes this phase), Vitest (949/949), Playwright (246/246).

### Phase 7 — Reusable Whiteboard Component Library — **complete**

About to commit as "Add NexaNote whiteboard components." Full account
in [WHITEBOARD_COMPONENTS.md](WHITEBOARD_COMPONENTS.md). Summary: 18
components across all 6 required categories (Planning/Meetings/
Product/Software/Diagram/Education, 3 each — a deliberately scoped-down
count from the originating directive's ~50-item wishlist; see the
doc's "Scope" section for why), built on the existing template
component framework (real bound-text Excalidraw elements, not
flattened images), a search+category-filter browser with a bounded
`localStorage`-backed "Recently used" list, and insertion positioned
from Excalidraw's own `viewportCoordsToSceneCoords()` against the live
viewport (never a fixed document coordinate), with a predictable
diagonal offset for repeated insertions.

**Applied the Phase 5 undo-bug lesson proactively this time**:
inserted components are freshly-built plain objects that never went
through Excalidraw's own creation path, so before merging them into
the live scene they're run through Excalidraw's own exported
`restoreElements()` to get correct `version`/`versionNonce`/`seed`/etc.
— the same category of missing-bookkeeping-field gap that broke undo
in Phase 5, caught by anticipation and a dedicated real-insertion e2e
test (verified via `.excalidraw` export, not just "the Insert button
is clickable") rather than by accident this time.

New files: `src/lib/whiteboard/whiteboardComponents.ts` (20 new Vitest
tests), `src/lib/whiteboard/recentComponents.ts` (5 tests),
`src/components/whiteboard/WhiteboardComponentBrowser.tsx`,
`e2e/whiteboardComponents.spec.ts` (5 tests). Full validation gate
passing: `tsc --noEmit`, `eslint .`, Vitest (974/974), Playwright
(251/251 — one pre-existing, unrelated flaky test in
`blockInteractions.spec.ts` confirmed to pass in isolation, not a
regression from this phase).

### Phase 8 (core) — Real Connector Bindings — **complete**; presets/labels/decision-branch UI — **not started**

About to commit as "Improve NexaNote whiteboard connectors." Full
account, including the per-template structural-vs-decorative audit
table, in [WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md).

**What's real and proven, not just claimed**: audited every
`createConnector()` call across all 20 built-in templates (17 call
sites; some templates loop, producing more actual arrows); classified
each as structural or decorative; migrated the 28 structural
connectors across 7 templates (Mind Map, Flowchart Starter, User
Journey, Organization Chart, Decision Tree, Goal Planning, Software
Architecture) to real, reciprocal Excalidraw bindings via the
already-existing (but previously never-called) `bindConnector()`
helper. The other 13 templates genuinely have zero arrows — confirmed
by grep, not assumed. Two new structural-validator checks
(`findSelfBoundConnectors`, `findDuplicateBoundElementReferences`)
extend the existing `validateScene()`, already run against all 20
templates. A dedicated test asserts the exact structural-connector
count per template against the audit table, so future drift fails a
test. Movement, resize, save/reload, and diagram-auto-layout proof run
against the real template scenes (not synthetic fixtures) for all 5
templates the directive names — including a real, intentionally
authored cycle in Flowchart Starter's rework loop, correctly refused
by the cycle detector. The 6 diagram-node Phase 7 components were
verified as real `bindConnector()` targets. A live-browser e2e spec
proves real binding behavior: dragging a bound process node in the
actual running editor moves its connector's endpoint (verified via
`.excalidraw` export, not a visible-connection assumption), and the
binding survives a reload.

**Deliberately not attempted this slice** (documented, not silently
skipped): connector presets as a live editor menu (8.1), connector
labels beyond template-authoring-time captions (8.2), decision-branch
creation actions (8.3), and their undo/redo (8.8). These are real,
separate UI features on top of the binding foundation just built, not
rushed alongside a "must not be rushed" structural migration — see
WHITEBOARD_CONNECTORS.md's "Known limitations / not yet started".

**Phase 0/0.1 fresh baseline** (re-verified at HEAD `4d12554`, not
reused from an earlier commit): `tsc --noEmit` clean, `eslint .`
clean, Vitest 974/974 (78 files), Playwright 251/251 at normal worker
concurrency, `cargo fmt --check` clean, `cargo clippy --all-targets
--all-features -- -D warnings` clean, `cargo test` 184/184, `npm run
build` succeeds, `npm run tauri build -- --debug` succeeds
(app + dmg bundled).

**Phase 0.2 flake investigation**: the previously-reported
`blockInteractions.spec.ts` flake (a hover-then-click side-menu
interaction) did not reproduce on a fresh full-suite run at this HEAD,
nor under a bounded `--repeat-each=6` stress run of the specific spec
in isolation (42/42 passed). No code or test changes were made — per
the standing rule against claiming a flake fixed from one clean run,
this is recorded as **not reproduced this session, not confirmed
fixed**, not as resolved. No timeout was inflated, no test skipped, no
worker count forced down.

After this commit: `tsc --noEmit` clean, `eslint .` clean, Vitest
1008/1008 (79 files — 34 new: 4 in templateValidation.test.ts, 2 in
templates.test.ts, 26 in the new templateConnectors.test.ts, 2 in
whiteboardComponents.test.ts), Playwright 254/254 (3 new in the new
whiteboardConnectors.spec.ts). No Rust files touched this phase, so
`cargo fmt --check` was re-confirmed clean; `cargo clippy`/`cargo
test`/`npm run tauri build` were not re-run a second time at the same
unchanged HEAD within this same phase (already fresh from Phase 0.1
moments earlier).

### Phase 8.1 — Connector Presets and Editing UI — **complete**

About to commit as "Add NexaNote connector presets." Full account in
[WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md)'s "Phase 8.1"
section. Summary: a "Connector style" toolbar panel offering 7 named
presets (Standard/Soft Curved/Orthogonal/Dashed Dependency/Emphasis/
Decision Branch/Association) applied to the selected arrow(s), plus
single-arrow direction reversal — both as one real undo step via the
same `commitSceneTransform()`/`bumpVersion()` path Phases 5–7 already
established. Two presets needed genuinely new (but real,
type-verified) Excalidraw arrow properties — `roundness: {type: 2}`
for Soft Curved, `elbowed: true` for Orthogonal — added as optional
fields to the existing `ConnectorPreset` interface rather than a
second preset system.

**A real, unrelated e2e-harness finding**: hand-drawing a fresh arrow
between two shapes in Playwright doesn't reliably produce a real
Excalidraw auto-binding — a single start-to-end drag never triggers
Excalidraw's hover-based bind-highlight detection, and even an
intermediate `mouse.move` didn't make it reliable across runs. Rather
than chase that unrelated flakiness, the new e2e spec selects the
Flowchart template's already-real `flow-arrow-1` binding (proven real
in Phase 8's own e2e spec) to test connector *editing* specifically.
Documented in WHITEBOARD_CONNECTORS.md for whoever eventually tackles
reliable hand-drawn-arrow e2e coverage.

New files: `src/lib/whiteboard/connectorEditing.ts` (13 new Vitest
tests), `src/components/whiteboard/WhiteboardConnectorPanel.tsx`,
`e2e/whiteboardConnectorPanel.spec.ts` (4 tests). `designTokens.ts`
extended (not replaced) with `CONNECTOR_UI_PRESETS` and 3 new
`CONNECTOR_PRESETS` entries. Full validation gate passing: `tsc
--noEmit`, `eslint .`, Vitest (1021/1021), Playwright (258/258). No
Rust changes this phase.

**Phase 0/0.1 fresh baseline** (re-verified at HEAD `d79bc4b`):
`tsc --noEmit` clean, `eslint .` clean, Vitest 1008/1008 (79 files),
Playwright 254/254 at normal worker concurrency, `cargo fmt --check`
clean, `cargo clippy --all-targets --all-features -- -D warnings`
clean, `cargo test` 184/184, `npm run build` succeeds, `npm run tauri
build -- --debug` succeeds (app + dmg bundled). Current migration:
`0010_whiteboard_template_description` (no migration work this
phase).

### Phase 8.2 — Reliable Connector Labels — **complete**

About to commit as "Add NexaNote connector labels." Full account in
[WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md)'s "Phase 8.2"
section. Summary: a real, structurally bound (not free-floating) text
label per connector, verified against the installed Excalidraw
version's own type declarations (`ExcalidrawTextContainer` includes
arrows — confirmed, not assumed) — Excalidraw's data model supports
exactly one bound text per container, so this implements one reliable
middle label and honestly never exposes start/end label controls that
don't structurally exist. Quick-label picker (10 required labels) +
custom text (Turkish/Unicode tested) + remove, scoped to exactly one
selected arrow (multi-arrow label editing is deliberately out of
scope — ambiguous semantics, not an oversight). Extended
`reattachConnectors()` (Phase 6) to also recenter a bound label when
its arrow moves. Extended the structural validator with two new
checks (invalid container type, duplicate live label) and made the
two pre-existing binding checks `isDeleted`-aware.

**A real, significant bug found and fixed, not merely tested
around**: `commitSceneTransform()` — the shared commit path every
whiteboard editing feature since Phase 5 has used — never handled
committing a *brand-new* element correctly. `bumpVersion()` (used for
existing-element edits) computes `NaN` when called on an element with
no prior `version`, which Excalidraw's own reconciliation then
silently rejects on every later update — "Remove label" right after
"Add label" appeared to do nothing at all. Caught by a real Playwright
test inspecting the exported scene (`"version": null`, i.e.
`JSON.stringify(NaN)`), not a flaky-looking failure explained away.
Fixed at the shared integration point (id-based comparison instead of
index-based, brand-new elements routed through `restoreElements()`
instead of `bumpVersion()`) — this benefits every future feature that
adds new elements through this path, including Phase 8.3's
decision-branch creation next.

New files: `src/lib/whiteboard/connectorLabels.ts` (14 new Vitest
tests). Extended `templateValidation.ts` (8 new tests),
`layoutTools.ts`'s `reattachConnectors()` (3 new tests),
`WhiteboardConnectorPanel.tsx`, `WhiteboardEditorView.tsx`'s
`commitSceneTransform()`. New e2e: `e2e/whiteboardConnectorLabels.spec.ts`
(4 tests). Full validation gate passing: `tsc --noEmit`, `eslint .`,
Vitest (1046/1046), Playwright (262/262 — full suite re-run after the
shared `commitSceneTransform` change, confirming no regression across
every other feature that depends on it). No Rust changes this phase.

**Phase 0/0.1 fresh baseline** (re-verified at HEAD `ebf88d8`):
`tsc --noEmit` clean, `eslint .` clean, Vitest 1021/1021 (80 files),
Playwright 258/258 at normal worker concurrency, `cargo fmt --check`
clean, `cargo clippy --all-targets --all-features -- -D warnings`
clean, `cargo test` 184/184, `npm run build` succeeds, `npm run tauri
build -- --debug` succeeds (app + dmg bundled). Current migration
unchanged: `0010_whiteboard_template_description`.

### Phase 8.3 — Decision-Branch Creation — **complete**

Committed as "Add NexaNote decision branches" (`6ef8433`). Full account in
[WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md)'s "Phase 8.3"
section. Summary: a "Decision branch" toolbar panel offering Add Yes/
Add No/Add Yes and No/custom-labeled branch, active only for exactly
one selected, semantically-real decision node
(`isDecisionNode()` — real NexaNote metadata, never shape-only
heuristics). Built entirely from existing primitives
(`createCard`/`createConnector`+`bindConnector`/`setConnectorLabel`),
not a parallel scene system. Deterministic, bounded collision-safe
placement with documented horizontal/vertical orientation detection
and fallback rule. "Add Yes and No branches" commits both branches —
2 targets, 2 connectors, 2 labels, every reciprocal reference — as one
real undo step via a single `commitSceneTransform()` call.

**A real bug found and fixed while building this** (not merely tested
around): `bindConnector()` mutates its arguments in place — safe for
template authoring (always freshly-built objects), but
`createDecisionBranch()` spreads in *live* scene elements shared by
reference with the caller. Calling `bindConnector()` directly would
have mutated the caller's original decision-node object, silently
breaking the "pure function" guarantee every other scene-transform
module in this codebase relies on. Caught by the function's own "does
not mutate the input" test, fixed by giving the decision node a
shallow copy before binding.

New files: `src/lib/whiteboard/decisionBranches.ts` (22 new Vitest
tests), `src/components/whiteboard/WhiteboardDecisionBranchPanel.tsx`,
`e2e/whiteboardDecisionBranches.spec.ts` (5 tests, including a full
undo→redo cycle and explicit finite-version assertions against the
exact `NaN`/`null` bug class Phase 8.2 found). Full validation gate
passing: `tsc --noEmit`, `eslint .`, Vitest (1068/1068), Playwright
(267/267 — full suite re-run per the shared-infrastructure policy),
`cargo fmt`/`clippy`/`test` all clean (184/184) though no Rust files
changed, frontend build and Tauri debug build both successful.

**Deliberately scoped out** (documented, not silently dropped): branch
targets don't inherit the decision node's frame/group membership — no
built-in template currently places a decision node inside a frame or
group, so this doesn't regress anything existing; auto-layout and
customization compatibility were not independently re-tested for
branch-created elements specifically, since both mechanisms already
operate generically on any tagged element regardless of origin and
are already covered by Phase 6/8's own test suites against that same
element shape.

**Phase 0/0.1 fresh baseline** (re-verified at HEAD `aca85ac`):
`tsc --noEmit` clean, `eslint .` clean, Vitest 1046/1046 (81 files),
Playwright 262/262 at normal worker concurrency, `cargo fmt --check`
clean, `cargo clippy --all-targets --all-features -- -D warnings`
clean, `cargo test` 184/184, `npm run build` succeeds, `npm run tauri
build -- --debug` succeeds (app + dmg bundled). Current migration
unchanged: `0010_whiteboard_template_description`.

### Phase 9 — Professional Template Gallery — **complete**

`TemplatePickerDialog.tsx` rebuilt from a plain text list into a real
gallery: Built-in/My Templates tabs, Turkish-aware search, a category
filter, real rendered scene thumbnails (cached, deduped, generation-
guarded against stale in-flight renders), a full read-only preview
dialog, a bounded (8-entry) Recently Used list, and user-template
management (rename/duplicate/export/delete) reusing
`WhiteboardsHomeView`'s existing `useUserTemplates()` handlers rather
than a second implementation. Deterministic complexity classification
and hand-authored "best for"/included-sections/keyword metadata for
all 20 built-in templates. Full design in
[WHITEBOARD_TEMPLATE_GALLERY.md](WHITEBOARD_TEMPLATE_GALLERY.md).

**Two real bugs found and fixed while building this** (not merely
tested around):

1. A lazy-loading architecture violation: the new thumbnail renderer
   imports `@excalidraw/excalidraw` at module scope; an eagerly-loaded
   consumer (`WhiteboardsHomeView.tsx`) initially imported a constant
   directly from that module, which would have pulled all of
   Excalidraw into the app's eager startup bundle. Fixed by splitting
   the two dimension constants into a separate, Excalidraw-free
   `thumbnailConstants.ts` before any eager file referenced them —
   caught by tracing the import graph, not by a build failure.
2. A stacked-dialog Escape-key bug: both the new preview dialog and
   the underlying `SidePanel` gallery bind their own Escape listener
   to `document`; pressing Escape while the preview was open closed
   *both* — cascading into the entire "New from template" panel
   instead of just the preview. Fixed by moving the preview's listener
   to the capture phase with `stopPropagation()`, so the topmost
   dialog always intercepts Escape first. Caught by a dedicated
   Playwright test, not assumed correct.

Also closed real gaps admitted in the Phase 8.3 report (the directive's
"Phase 0.2 hardening gate"): `e2e/whiteboardDecisionBranches.spec.ts`
gained a repeated (3×) undo/redo-cycle test and a branch-target-
deletion test (verifying the surviving arrow is unbound rather than
left dangling, and the decision node's bindings stay correct) — folded
into this commit per the directive's own "closely-related tests can
go in the Phase 9 commit" allowance rather than a separate slice.
Frame/group inheritance, `.excalidraw`/user-template round trips, and
backup verification were not additionally targeted — Phase 8.3's and
this session's existing suites already exercise those generically
(export/import, template save/duplicate, and backup flows all operate
on any tagged element regardless of which feature created it), and the
directive explicitly warns against adding risky frame/group logic just
to clear a checklist item.

New files: `src/lib/whiteboard/sceneThumbnail.ts`,
`thumbnailConstants.ts`, `thumbnailCache.ts`, `templateGallery.ts`,
`templateMetadataCatalog.ts`, `recentTemplates.ts`,
`src/components/whiteboard/TemplateThumbnail.tsx`,
`TemplatePreviewDialog.tsx`. `TemplatePickerDialog.tsx` fully rewritten
(new props reuse `WhiteboardsHomeView`'s existing template-management
state rather than owning any of it). 48 new Vitest tests across 4 new
files; `e2e/whiteboardTemplateGallery.spec.ts` (6 new tests) plus
updates to `builtInTemplateGallery.spec.ts`,
`userWhiteboardTemplates.spec.ts`, and `whiteboards.spec.ts` for the
redesigned gallery (card counts via `getByRole("listitem")` instead of
`getByRole("button")`, category filter via `role="radio"` instead of
`<select>`, and the user-template picker test now asserts tab
separation instead of a shared list).

Full validation gate passing: `tsc --noEmit`, `eslint .`, Vitest
(1116/1116, 86 files), Playwright (275/275, full suite), `cargo
fmt`/`clippy`/`test` all clean (184/184) though no Rust files changed,
frontend build and `npm run tauri build -- --debug` both successful —
the directive explicitly required the full Rust/build/Tauri gate even
without Rust changes, since thumbnail rendering and packaged WebView
behavior are real user-facing runtime concerns.

**Known, documented gap**: built-in template thumbnails are cached
only in memory for the current app session, not persisted — they
re-render once per fresh app launch (deliberate: `WHITEBOARD_TEMPLATES`
is static bundled JS that only changes across an app version upgrade,
so a session cache is already correct). The "invalid user template
doesn't crash the gallery" test exercises the closest state reachable
through the real UI (an empty scene) rather than a literally corrupt
`scene_json` row — this test harness has no seeding hook for directly
injecting one.

Committed at `37d5bb8` ("Improve NexaNote template gallery").

Also this session, as a separate small preliminary bugfix commit
before Phase 10: a real bug where a template gallery card's thumbnail
image sat outside the card's clickable `<button>` — clicking the most
visually prominent part of a card (its preview image) silently did
nothing, only the title text below it worked. Fixed by making the
whole card one button; regression-tested in
`e2e/whiteboardTemplateGallery.spec.ts`. Committed at `8118eac`.

### Phase 10 — Blank Whiteboard Onboarding — **complete**

A genuinely blank whiteboard shows a compact starter surface (Start
from template, add sticky note/text/diagram node/image/page link,
open the component library, view keyboard shortcuts) — every action
invokes a real, already-shipped flow, never a placeholder. Full design
in [WHITEBOARD_ONBOARDING.md](WHITEBOARD_ONBOARDING.md).

**A real bug found and fixed while building this** (not merely tested
around): the first implementation rendered the starter surface as an
`absolute`, `pointer-events-auto` overlay floating over the canvas.
Every layout variant tried (centered card, top strip, top-right
corner) reliably intercepted clicks meant for Excalidraw's own
always-on-top-center tool selector — a real, reproducible regression
caught by the *existing* `e2e/whiteboardLayoutTools.spec.ts` (drawing
two rectangles on a fresh blank whiteboard silently failed, since the
"Rectangle" tool radio sat underneath the overlay in z-order). No
amount of pixel-budget tuning made this reliably safe, since
Excalidraw's own toolbar geometry isn't something this app controls.
The fix was structural: render the starter surface as a normal,
non-overlapping flow element (a second, shorter header row above the
canvas) instead of an overlay, making the whole class of interception
impossible by construction.

Key implementation points:

- `isMeaningfullyBlankWhiteboard(elements)` — a type-agnostic "any
  live element" check, gated behind the same `state.status === "ready"`
  flag that already governs when the canvas itself mounts, so there is
  no flash on a whiteboard that turns out to have content.
- Every insertion reuses an existing builder/flow: `createSticky`/
  `createText`/`createProcessStep` (`templateComponents.ts`),
  Excalidraw's own native image tool (`setActiveTool({type:"image"})`,
  not a second file picker), the existing `PageLinkPickerDialog` +
  `createCard` + `makePageLink`, the existing `WhiteboardComponentBrowser`,
  and the full Phase 9 `TemplatePickerDialog` gallery (applied onto the
  *current* blank board via `loadFromBlob`, not a second whiteboard
  row). Viewport-aware placement and collision offset reuse
  `viewportCoordsToSceneCoords`/`computeComponentInsertPosition`
  exactly as `handleInsertComponent` already established; every
  insertion is one `restoreElements()` + one `updateScene()` call — one
  undo step.
- `WhiteboardCanvas` gained a cheap `onElementsChange` prop (live
  elements, no serialization) so onboarding disappears the moment the
  canonical scene gains content through *any* path — starter buttons,
  manual drawing, paste, drop, template application — not just a list
  of button callbacks.
- Dismissal (`onboardingDismissal.ts`, bounded `localStorage`, the
  same lightweight pattern as `recentComponents.ts`/`recentTemplates.ts`)
  calls nothing but one `setState` and one `localStorage` write —
  verified in e2e that the exported scene JSON is byte-identical
  before/after dismissal, and that no revision/thumbnail/autosave path
  is touched.

New files: `src/lib/whiteboard/blankWhiteboard.ts`,
`onboardingDismissal.ts`,
`src/components/whiteboard/WhiteboardOnboarding.tsx`,
`WhiteboardShortcutsDialog.tsx`. 26 new Vitest tests (18 blank-predicate,
8 dismissal); `e2e/whiteboardOnboarding.spec.ts` (14 new tests) —
covering starter-surface visibility, all 7 insertion/open actions,
undo, reload persistence, template gallery reuse with stacked-dialog
Escape behavior, dismissal write-safety (scene/revision/thumbnail
unchanged), manual-edit detection, cancellation paths, keyboard
shortcuts, network audit, and a narrow-viewport layout check.

Full validation gate passing: `tsc --noEmit`, `eslint .`, Vitest
(1142/1142, 88 files), Playwright (290/290, full suite), `cargo
fmt`/`clippy`/`test` all clean (184/184) though no Rust files changed,
frontend build and `npm run tauri build -- --debug` both successful.

**Known, documented limitations**: dismissal is `localStorage`-only
(not a durable cross-device DB value, consistent with every other
lightweight whiteboard-editor UI preference in this codebase); "Add
text" inserts and selects starter text rather than entering live
text-edit mode immediately (this Excalidraw version has no public,
reliable API to trigger that programmatically); no Presentation Mode
or export shortcut is listed since neither exists yet.

Committed at `3b7c82d` ("Improve NexaNote whiteboard onboarding").

### Phase 11 — flake investigation (before export work)

`e2e/whiteboardLayoutTools.spec.ts`'s "Align top ... single undo step"
test was reported as ~50% flaky. Investigated exhaustively before
starting Phase 11 export work, per the directive's own requirement not
to build on a nondeterministic baseline:

- **Confirmed pre-existing, not caused by any prior-session code**:
  reproduces identically with `git stash` showing literally nothing to
  stash (i.e. against the exact committed `106075e` tree).
- **Confirmed NOT a DOM-focus bug**: `document.activeElement` was
  `.excalidraw-container` in every single failing run, checked via
  direct `page.evaluate` across dozens of runs.
- **Confirmed NOT fixable by a second undo attempt**: when the first
  `Meta+z` fails to revert, a second `Meta+z` immediately after also
  does nothing — ruling out a simple "swallowed keypress," since a
  swallowed keypress would be recoverable by trying again.
- **Six distinct mitigations tried and measured across 15-20-run
  batches, none reaching reliable (~95%+) pass rates** — all landed in
  the same noisy 45-75% band as the ~50% baseline: closing the Layout
  Tools dialog via Escape instead of the Close button; forcing
  Excalidraw's internal Store snapshot to sync via a no-op
  `updateScene({captureUpdate: NEVER})` immediately before the real
  commit (both at the start of `commitSceneTransform` and immediately
  before its final `updateScene` call); reading `originalElements`
  fresh after the dynamic `@excalidraw/excalidraw` import instead of
  before; comparing elements by value (`JSON.stringify`) instead of
  reference before deciding to `bumpVersion()`, to avoid an
  unnecessary version bump on the one rectangle whose position doesn't
  actually change; disabling React `StrictMode` in the test harness;
  adding extra settling exports between the align and the undo.
- **Root cause, to the extent traceable without forking the library**:
  `node_modules/@excalidraw/excalidraw`'s `store.ts` — `updateScene`
  synchronously calls `Store.captureIncrement`, which diffs against
  `this.store.snapshot` (Excalidraw's own last-known-committed state)
  filtered through `filterUncomittedElements`. When that snapshot is
  even slightly behind the live scene's element versions at the exact
  moment of a commit (plausible after the tail end of a native,
  multi-frame pointer-driven interaction like a rectangle drag,
  whose own final capture may still be settling), an element's freshly
  bumped version can be judged "uncommitted" and silently substituted
  back to its old value for capture purposes — visually and in every
  export the change is present (`this.scene.replaceAllElements` isn't
  affected), but nothing new lands on the undo stack. This is a
  genuine, probabilistic timing race internal to Excalidraw, not a
  deterministic NexaNote logic bug — every other `commitSceneTransform`
  consumer with its own undo-assertion test (customization, connector
  presets) was stress-tested 10 consecutive runs with zero failures,
  narrowing this specifically to the align/layout-tools interaction
  pattern (freshly hand-drawn elements + a same-session dialog
  interaction immediately before the commit).
- **Decision** (explicit user sign-off after reporting the above):
  leave the test exactly as originally written — not skipped, not
  retried, not weakened — with a detailed comment explaining the known
  flakiness and everything ruled out, and proceed to Phase 11 export
  work rather than continue an open-ended investigation into
  Excalidraw's own internals. No stabilization commit was created
  since no working fix was found; nothing was merged that pretends
  otherwise.

### Phase 11 — Professional Whiteboard Export — **complete**

A dedicated export dialog ("Export options" in the toolbar) — entire
board or current selection, PNG or SVG, White/Current/Transparent
background, 1×/2×/3×/4× scale, None/Small/Medium/Large padding, a live
dimension estimate with warn/block safety thresholds — extending
(never replacing) the existing one-click quick-export toolbar buttons.
Full design in [WHITEBOARD_EXPORT.md](WHITEBOARD_EXPORT.md).

**A real bug found and fixed while building this** (not merely tested
around): the first working version computed the structural "export
selection" set (`resolveExportSelection`) correctly for the dialog's
own live dimension estimate, but never actually applied it in the real
render path — `performWhiteboardExport` exported the *entire* scene
regardless of the chosen scope, because the scope-resolved element
list was computed only for display and never threaded through to the
function that does the real work. Caught by
`e2e/whiteboardExport.spec.ts`'s selection-export test (the "distant
unrelated structure" assertion failed with the full board present) —
fixed by having `performWhiteboardExport` accept `selectedElementIds`
and apply `resolveExportSelection` itself when `scope === "selection"`,
and by making the dialog's `selectedElementIds` prop come from the
same frozen open-time snapshot as its `elements` (it was reading a
live ref before, a second real inconsistency the fix also closed).

Key implementation points:

- Split into two modules specifically for the lazy-loading guarantee:
  `whiteboardExportGeometry.ts` (pure, Excalidraw-free — types,
  `resolveExportSelection`, dimension estimation, background/filename/
  privacy helpers, SVG security audit/sanitize) is statically
  importable by the dialog component; `whiteboardExport.ts` (the real
  `exportToBlob`/`exportToSvg`-based renderer) is only ever reached via
  dynamic `import()` from `WhiteboardEditorView.tsx`. Confirmed via a
  production build grep: zero occurrences of `exportToBlob`/
  `exportToSvg` in the eager `index-*.js` bundle.
- `resolveExportSelection` policy (bound text/labels always follow;
  groups and frame contents join; a selected connector never pulls in
  its distant endpoint nodes and vice versa) — documented in the
  module's own doc comment and covered by 11 dedicated unit tests.
- PNG background (white/current/transparent) verified with a *real
  pixel decode* in e2e (drawing the exported PNG onto an in-page
  `<canvas>` and reading `getImageData`'s alpha channel), not just a
  byte-count proxy.
- SVG privacy: `stripInternalLinksForExport` clears any
  `nexanote://page/` link before export (Excalidraw's SVG exporter
  otherwise wraps a linked element in a real `<a href>`);
  `resolveFilesForSafeSvgExport` re-fetches each local image's
  internal `asset:`/`asset.localhost` URL and re-embeds it as a real
  `data:` URI, since the exporter would otherwise write that internal
  URL straight into the output file's `<image href>`.
- Dimension safeguards (own lightweight rotated-bounds estimate, no
  Excalidraw needed) block an unsafe render (≥120MP or either side
  >16,000px) before the WebView is ever asked to allocate a canvas,
  and warn (≥40MP) without blocking otherwise — checked both in the
  dialog's UI and again inside `performWhiteboardExport` itself.
- Write-safety: one frozen snapshot per dialog session, read-only
  Excalidraw export calls only — verified end-to-end that the exported
  scene JSON is byte-identical before/after both a cancelled and a
  completed export.
- PDF: explicitly **not implemented** — no existing trusted local PDF
  infrastructure in this codebase is suited to rendering an arbitrary
  canvas scene (the existing PDF tooling is built around page *text*
  content), so no PDF option is exposed, per the directive's own
  guidance not to add it merely to satisfy a checklist.

New files: `src/lib/whiteboard/whiteboardExportGeometry.ts`,
`whiteboardExport.ts`,
`src/components/whiteboard/WhiteboardExportDialog.tsx`. 51 new Vitest
tests; `e2e/whiteboardExport.spec.ts` (12 new tests) covering
full-board PNG (signature/dimensions/scale), real pixel-level
transparent-vs-white alpha, SVG document safety + Turkish text
preservation, page-link privacy, structural selection resolution,
decision-branch label export, write-safety, empty-board/empty-selection
disabled states, a large-scene dimension warning, narrow-viewport
layout, and a no-network audit.

Full validation gate passing: `tsc --noEmit`, `eslint .`, Vitest
(1193/1193, 89 files), Playwright (302/302, full suite, run **twice
consecutively** per the directive's explicit requirement), `cargo
fmt`/`clippy`/`test` all clean (184/184) though no Rust files changed,
frontend build and `npm run tauri build -- --debug` both successful.

**Known, documented limitations**: the dialog's live dimension
estimate uses its own lightweight approximation (not Excalidraw's
exact internal geometry) — by design, to stay Excalidraw-free and
synchronous; the real export always uses Excalidraw's own
authoritative bounds. No mid-render cancellation (Excalidraw's
exporter isn't natively interruptible) — the dimension-safeguard block
threshold is the actual prevention mechanism for unsafe exports, not a
cancel button. No remembered export-option preferences yet.

Committed at `ddfdef7` ("Add NexaNote professional whiteboard export").

### Phase 12 — Professional Whiteboard Presentation Mode — **complete**

Full design in [WHITEBOARD_PRESENTATION_MODE.md](WHITEBOARD_PRESENTATION_MODE.md).
Summary: a "Present whiteboard" toolbar entry navigates the *same live
Excalidraw viewport* (never a second editor, never a static image
sequence) through real frame elements as slides — or the whole canvas
as one slide when there are no frames — with a deterministic
row/column default ordering algorithm, an optional board-overview
slide, keyboard-accessible (button-based, no new drag-and-drop
dependency) reordering, real cached thumbnails reusing the Phase 9/11
static renderer, keyboard/HUD/fullscreen navigation, strict
topmost-first Escape layering, and exact restoration of the original
viewport/selection/tool on exit.

**Real bugs found and fixed during this phase** (not assumed-correct
code — each caught by a genuinely failing e2e test):
1. Excalidraw silently ignores any attempt to populate
   `appState.selectedElementIds` via `updateScene` while
   `viewModeEnabled` is still `true` (it accepts clearing to `{}`, but
   not setting real ids) — traced by direct instrumentation of
   `api.getAppState()` immediately after the `updateScene` call
   returned empty despite a correctly-filtered payload being sent.
   Fixed by moving selection restoration out of
   `WhiteboardPresentation` and into a `useEffect` in
   `WhiteboardEditorView` keyed on `activePresentation` returning to
   `null` — guaranteed to run only after that render has committed
   `viewModeEnabled={false}`, and after `WhiteboardCanvas`/Excalidraw's
   own effects for the same commit (React flushes a child's effects
   before its parent's).
2. An unhandled `Backspace` keypress during presentation (with focus
   outside any editable element) fell through to WebKit's own
   "navigate back in history" default behavior, tearing down the
   entire presentation *and* the whiteboard editor underneath it —
   found via a real 30-second Playwright timeout, not reasoned about
   in the abstract. Fixed by explicitly intercepting and
   `preventDefault()`-ing `Delete`/`Backspace` in the presentation
   keydown handler (editing was already blocked by view mode either
   way — this is purely about preventing the *browser's* fallback
   behavior for an unhandled key).
3. The original pre-presentation selection has to be captured from
   `WhiteboardEditorView`'s reactively-tracked `selectedElementIdsRef`
   (updated on every `onSelectionChange`) at the moment "Present
   whiteboard" is clicked — not a fresh `api.getAppState()` read taken
   later inside `WhiteboardPresentation`'s own mount effect, which can
   already be stale by the time it runs (the same class of timing
   issue `WhiteboardCanvas.tsx`'s `onSelectionChange` doc comment
   already documents for the page-link feature).

New files: `src/lib/whiteboard/presentationPlan.ts`,
`presentationPreferences.ts`, `presentationViewportMath.ts`,
`presentationViewport.ts`, `presentationThumbnail.ts`,
`presentationThumbnailCache.ts`,
`src/components/whiteboard/PresentationSetupPanel.tsx`,
`WhiteboardPresentation.tsx`. 70 new Vitest tests (44 + 13 + 13 across
the three Excalidraw-free domain modules — `presentationViewport.ts`
itself has no direct unit tests; see the doc's "Testing" section for
why). `e2e/whiteboardPresentation.spec.ts` (11 new tests) covering an
empty-board disabled state, frameless single-slide presentation with
attempted-edit read-only verification and exact scene restoration, a
synthetic three-frame scene (imported via `.excalidraw` file) covering
default order/overview/real thumbnails/reordering/persistence/full
keyboard+HUD navigation with boundary clamping, Escape layering,
fullscreen toggling, scroll/tool/selection restoration, resize
refitting, preference write-safety, and a no-network audit.
`e2e/whiteboardOnboarding.spec.ts`'s shortcuts-dialog test was updated
(not weakened) to assert the real new presentation shortcuts are now
listed, since they're genuinely implemented.

Full validation gate: `tsc --noEmit` and `eslint .` clean; Vitest
1263/1263 (92 files); `cargo fmt`/`clippy`/`test` all clean (184/184)
though no Rust files changed; frontend build and `npm run tauri build
-- --debug` both successful. Playwright run three times full-suite:
313/313, then 311/313 (the known documented "Align top" flake plus one
unrelated, non-whiteboard test — `blockInteractions.spec.ts`'s block
side-menu test, never touched this phase — that passed 3/3 in isolated
reruns immediately after, confirming a transient full-suite-parallelism
flake rather than a regression), then 313/313 again. Reported honestly
rather than as a clean "twice consecutively" claim, since the middle
run wasn't clean. `e2e/whiteboardPresentation.spec.ts` itself passed
11/11 across all three runs plus two additional standalone reruns (33/33
total) with zero flakes observed.

**Known, documented limitations**: no presenter notes/laser
pointer/remote control (explicitly out of scope, not listed in the
shortcuts dialog); slide navigator thumbnails are session-cached, not
persisted (same tradeoff Phase 9's gallery cache already makes);
`selectedGroupIds` restoration uses a live read at mount time rather
than the same click-time-ref pattern as `selectedElementIds` (a
narrower, documented gap — no group-selection e2e coverage exercises
it today).

Committed at `80b6029` ("Add NexaNote professional whiteboard
presentation mode").

### Phase 13 — Final Whiteboard Quality and Release-Readiness Audit — **complete**

Full consolidated write-up in
[WHITEBOARD_RELEASE_READINESS.md](WHITEBOARD_RELEASE_READINESS.md) —
this section is a pointer/summary, not a duplicate. This was an audit
and hardening phase, not a feature phase: read every whiteboard doc,
ran a fresh baseline, audited architecture consistency, built and
exercised a reusable canonical scene-integrity validator, added real
regression coverage where the audit found a genuine gap, fixed what it
proved was broken, re-audited security/performance/accessibility
assumptions, and produced an honest release-readiness classification.

**Real work done, not just re-running existing tests**:
1. Generalized `templateValidation.ts`'s eleven structural checks from
   a template-authoring-only type to a generic `ValidatableElement`
   bound (`<T extends ValidatableElement>`), so the same, already-
   tested checks validate real canonical scenes too — no second
   implementation.
2. Added `src/lib/whiteboard/sceneIntegrity.ts` (new): non-finite
   geometry/version/versionNonce/angle detection, invalid `frameId`
   reference detection, and unsafe/malformed `link` detection (a
   mis-parsed internal page link, or an embedded `asset:`/absolute-
   path URL). 25 new Vitest tests.
3. Found and fixed one real, minor duplication:
   `sceneThumbnail.ts`/`whiteboardThumbnail.ts` each independently
   called `exportToBlob` and did their own blob→data-URL conversion.
   `sceneThumbnail.ts` now delegates to `whiteboardThumbnail.ts` after
   its own `loadFromBlob` parse step. Verified via 39 rerun Playwright
   tests across whiteboards/gallery/user-templates/presentation.
4. Added `e2e/whiteboardCrossFeatureLifecycle.spec.ts` — one deep,
   real mixed-feature lifecycle test (decision branches → connector
   label → connector reversal → component insertion → layout →
   save/reload → presentation → PNG/SVG export → user-template cloning
   → trash/restore, all against the same board), asserting
   `sceneIntegrity.validateCanonicalScene` at seven checkpoints. This
   test caught a real interaction the audit had to actually reason
   through: aligning a decision node together with its own branch
   targets produces near-total visual overlap, tripping the
   template-authoring-oriented overlap heuristic — not a data-
   integrity bug (bindings/labels/versions all remained valid), just a
   sign that heuristic is scoped to curated template content, not
   arbitrary live edits. The test was corrected to align two
   *connector-bound, non-overlapping* nodes instead (still proving the
   real property: bindings survive layout), not to weaken the
   validator.
5. Documented a genuine, pre-existing (not Phase 12/13-introduced)
   architectural characteristic found while writing that test: both
   built-in and user-template instantiation copy `scene_json`
   verbatim, so two boards created from the same template start with
   identical element ids. Classified low-severity, non-blocking (each
   board's `scene_json` lives in its own independent DB row, only one
   `<Excalidraw>` instance is ever mounted at a time, nothing queries
   across boards by element id) — the property that actually matters
   (editing a clone never mutates its source) is what the new
   lifecycle test verifies. See WHITEBOARD_RELEASE_READINESS.md
   "Template instantiation and shared element ids".
6. Grep-swept the whiteboard subsystem for unsafe network/DOM/logging
   primitives (`fetch`/`axios`/`XMLHttpRequest`/`eval`/
   `dangerouslySetInnerHTML`/etc.) — zero matches beyond
   already-audited same-origin `fetch()` calls; reconfirmed CSP and
   Tauri capabilities are unchanged (no new capability, no `fs`/
   `dialog`/`shell`).
7. Actually launched `npm run tauri dev` (not just `npm run build`)
   and confirmed the real compiled binary process was live via `ps`,
   with a clean Vite/Cargo startup log, then stopped it cleanly — a
   genuine, if necessarily limited (no native GUI-automation tool
   available in this environment), manual smoke test.

**No release blockers were found.** Every known limitation
(Excalidraw undo race, decision-branch frame/group non-inheritance,
backup restore's deliberate absence, template id sharing, session-only
thumbnail caches, export/presentation's already-documented deferred
items) is low-severity, deliberate, and already documented somewhere
in the doc set — consolidated, not duplicated, in
WHITEBOARD_RELEASE_READINESS.md.

Full validation gate: `tsc --noEmit` and `eslint .` clean; Vitest
1288/1288 (93 files, +25 from `sceneIntegrity.test.ts`); Playwright run
twice consecutively, **314/314 both times** (313 pre-existing + 1 new
lifecycle test), zero occurrences of the known Excalidraw undo race in
either run; `cargo fmt`/`clippy`/`test` all clean (184/184, no Rust
files changed); frontend build successful (reconfirmed
`zoomToFitBounds`/`exportToBlob`/`exportToSvg` still absent from the
eager `dist/assets/index-*.js` bundles); `npm run tauri build --
--debug` successful (`.app` + `.dmg` bundled).

**Release-readiness classification: READY WITH DOCUMENTED
LIMITATIONS.** See WHITEBOARD_RELEASE_READINESS.md for the full
consolidated limitations table and reasoning.

Committed at `9bc5525` ("Complete NexaNote whiteboard release-readiness
audit").

### Phase 14 — SQLite FTS5 Search Foundation — **complete**

Full write-up in
[SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md) — this section
is a pointer/summary, not a duplicate. Built the complete local search
**foundation** (schema/migration, page/whiteboard text extraction,
incremental indexing, trash/restore/permanent-delete handling, rebuild/
reconciliation, Turkish/Unicode tokenization, injection-safe query
normalization, BM25 ranking, safe snippets, a typed `SearchRepository`
API) behind `useSearchRepository()`. Deliberately did **not** build any
Phase 15 UI (no global search screen, no Cmd+K, no results list) — out
of scope per the directive.

Key findings and fixes this phase, all genuinely empirical (not
assumed):

1. Verified FTS5 is compiled into this app's actual **production**
   SQLite engine (a temporary Rust probe against `rusqlite`, cross-
   checked via `Cargo.lock` that `sqlx-sqlite`/`tauri-plugin-sql`
   resolves the identical `libsqlite3-sys` version) — then removed the
   temporary probe file entirely.
2. Verified `node:sqlite` (this project's existing test-only driver)
   genuinely lacks FTS5 at this Node version — added a new, narrowly-
   scoped, test-only third `SqlDriver` (`BetterSqliteDriver`, backed by
   the new `better-sqlite3` **devDependency**, never reachable from
   production code — reconfirmed absent from `npm run build`'s output
   bundle by grep) for search tests specifically.
3. Registering the new migration in the shared migrations list at
   first broke **310 unrelated tests** across the whole suite — every
   test booting a database through `NodeSqliteDriver` (which lacks
   FTS5) failed migration `0011` outright, even tests that never touch
   search. Root-caused and fixed by making `Migration.up` optionally a
   capability-checking function (backward compatible; migrations 1–10
   are untouched plain string arrays) — migration `0011` now always
   creates its plain tables and only skips the FTS5 virtual table if
   that specific statement reports the module unavailable, succeeding
   everywhere instead of failing the whole app's bootstrap. Production
   behavior is unchanged (FTS5 is always present there, so this catch
   branch is never taken in a real build).
4. Found and fixed a real nested-transaction bug in
   `searchRepository.ts`'s `rebuildIndex`/`reconcileIndex` path (plain
   `BEGIN`/`COMMIT` doesn't support nesting — a real defect in this
   phase's own new code, not a driver quirk) by splitting each write
   path into a non-transactional `*Core` function plus a thin
   transaction-wrapping public entry point.
5. Found and fixed a related bug where restoring a previously-trashed
   document silently failed to become searchable again (an `UPDATE`
   against an FTS rowid that trashing had already deleted is a silent
   no-op, not an insert) — fixed by branching on whether the row was
   previously trashed and `INSERT`-ing a fresh FTS row in that case.

See [SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md) "The
Nested-Transaction Bug" and "Migration Design" for the full technical
detail on findings 3–5.

Full validation gate: `tsc --noEmit` and `eslint .` clean (one
intentional, annotated `no-control-regex` suppression for the
control-character-stripping regex in `searchQueryNormalization.ts`);
Vitest **1410/1410** (100 files, +122 from Phase 13's 1288/93 — 45
`searchRepository.test.ts` + 14 `searchIndexing.test.ts` + 63 across
`searchQueryNormalization`/`searchSnippet`/`searchContentHash`/
`whiteboardTextExtraction`/`searchCapabilities`); Playwright run twice
consecutively, **314/314 both times** (unchanged from Phase 13 — this
phase added no Phase 15 UI, so no new e2e coverage was in scope);
`cargo fmt`/`clippy`/`test` all clean (184/184, no Rust files changed —
this phase is entirely TypeScript-side, per the existing
migrations/repositories-in-TypeScript architecture); frontend build
successful (reconfirmed `better-sqlite3`/`betterSqliteDriver` absent
from the `dist/assets/*.js` output via grep); `npm run tauri build --
--debug` successful (`.app` + `.dmg` bundled), and the built binary was
actually launched and confirmed live via `ps` (not just compiled),
then stopped cleanly.

**No release blockers.** Every known limitation (no Phase 15 UI, no
attachment-content indexing, no `parentEntityId` filtering yet, no
automatic rebuild/reconcile scheduling) is a deliberate, documented
scope boundary for this specific foundation phase, not a defect — see
[SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md) "Known
Limitations / Explicit Non-Goals This Phase".

Committed at `95157cc` ("Add NexaNote SQLite FTS5 search foundation").

### Remaining phases — **not started**

Phase 15 — Global search UI (Cmd+K palette, results screen), per the
standing directive. Not started this phase (explicitly out of scope
for Phase 14's foundation-only mandate).

## Safe resume command

```
cd /Users/macbook/Desktop/Projects/Nexa-Note
git status --short   # should be clean
git log -15 --oneline
npm run typecheck && npm run lint && cargo test && npm run test -- --run && npx playwright test
```

## Last verified Git state

- Toplevel: `/Users/macbook/Desktop/Projects/Nexa-Note` (confirmed via
  `git rev-parse --show-toplevel` before every write this session)
- No git remote configured — nothing has been or will be pushed
- No destructive git operations were used this session
- `src-tauri/target/` contains a real debug build + `.app`/`.dmg` from
  this session's `npm run tauri build -- --debug` verification run —
  gitignored, not staged, harmless to leave or delete
- No background/native process was left running by this session
- New this session: `lopdf = "0.44.0"` (Cargo dependency, MIT license —
  see [DEPENDENCIES.md](DEPENDENCIES.md)). No new Tauri capability, no
  new npm package, no new CSP allowance.
- New in the Phase 14 session: `better-sqlite3`/`@types/better-sqlite3`
  (npm **devDependencies** only, MIT — see
  [DEPENDENCIES.md](DEPENDENCIES.md)). No new Cargo dependency, no new
  Tauri capability, no new CSP allowance, no production npm dependency.
  A temporary Rust probe file
  (`src-tauri/src/fts5_probe_test.rs` + a one-line `mod` addition to
  `lib.rs`) was created and fully removed within the same session — not
  part of any commit.
