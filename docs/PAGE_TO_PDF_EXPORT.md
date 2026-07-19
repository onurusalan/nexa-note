# NexaNote Page to PDF Export

A real, local, controllable PDF export — a fifth option in the "Export
page" menu (`src/components/pageHeader/PageExportMenu.tsx`), alongside
Markdown/plain text/HTML/NexaNote JSON. Not a browser print dialog, not
a cloud service, not a screenshot: every glyph position is computed
from real character-width metrics and drawn as PDF text-showing
operators via direct `lopdf` object construction — the same approach
`images_to_pdf.rs` already established for Document Tools.

## Two-Sided Architecture

- **TypeScript** (`src/lib/pageExport/pdfDrawPlan.ts`) already has the
  block model and every repository this app uses — it walks the page's
  `EditorBlock` tree (the same structure `exportBlocks.ts` walks for
  Markdown/HTML) and produces a flat, JSON-serializable "draw plan":
  headings, paragraphs, bulleted/numbered/checklist items (with real
  incrementing numbers, tracked per depth and reset when interrupted —
  unlike Markdown export, which can just always emit "1." and let the
  renderer auto-number), quotes, code blocks, tables, and
  attachment/whiteboard references. Images are resolved to raw bytes
  through the same attachment pipeline `imageBlock.tsx` already uses;
  whiteboard blocks are resolved to their cached thumbnail PNG
  (`whiteboard_thumbnails`, migration 0009) when one exists.
- **Rust** (`src-tauri/src/document_tools/page_to_pdf.rs`) receives
  only already-resolved text runs and raw image bytes — never a block
  tree, never a database query of its own — and performs the real
  layout: word wrap, page breaks, headings, list prefixes, quote bars,
  code-block backgrounds, table grids, link annotations, and image
  placement.

## No New Dependency

Reuses `lopdf` (already added for PDF Merge — see
`docs/DEPENDENCIES.md`), extended with real text layout instead of
just image/page assembly. No `printpdf` — already rejected earlier in
this project's history for its large optional-layout dependency tree.

## Fonts and the WinAnsiEncoding Limitation

Text is drawn using the PDF standard-14 fonts (Helvetica,
Helvetica-Bold, Helvetica-Oblique, Courier) with `WinAnsiEncoding` — no
font file is embedded. This keeps the implementation dependency-free
(no TrueType parsing/subsetting/CID font machinery) at a real,
documented cost: only glyphs representable in WinAnsiEncoding
(essentially Windows-1252/cp1252) can be drawn.

**Known limitation, deliberately scoped this way**: Turkish dotless
`ı`/`İ` and `ş`/`ğ` (and their capitals) are not in WinAnsiEncoding.
Rather than render them incorrectly or silently drop them, they are
substituted with their closest ASCII form (`ı`→`i`, `İ`→`I`, `ş`→`s`,
`Ş`→`S`, `ğ`→`g`, `Ğ`→`G`) — see `char_to_winansi`. Turkish `ç`/`ö`/`ü`
(and capitals) *are* representable in WinAnsiEncoding (they sit in its
Latin-1-identical 0xA0-0xFF range) and render correctly, unmodified.
Any other character outside WinAnsiEncoding becomes `?` rather than
corrupting the PDF string. A handful of common typographic symbols
that live in cp1252's 0x80-0x9F byte range at *different* Unicode
codepoints (bullet, en/em dash, curly quotes, ellipsis, trademark) have
explicit mappings, since the generic "Unicode codepoint == byte value"
passthrough only holds for 0x20-0x7F and 0xA0-0xFF.

Character-width metrics for ASCII 32-126 are the standard,
widely-reproduced Adobe Core-14 Helvetica AFM values (the same public
numbers ReportLab/PDFBox/TCPDF and every other non-Adobe PDF library
use). Characters outside that range use an approximate fallback width
— slightly less precise word-wrapping for accented Latin text, never
incorrect glyph rendering.

## Real Bugs Found and Fixed via Visual Inspection

The Rust unit tests (reopening every generated PDF with `lopdf`'s own
parser) caught structural problems but not rendering correctness — two
real, user-visible bugs were only caught by actually rendering a
generated PDF to an image and looking at it (`qlmanage -t`, macOS's
own QuickLook/PDFKit engine, a real renderer independent of `lopdf`):

1. **Bullet glyph rendered as `?`.** The bullet character (U+2022)
   isn't ≤ 0xFF, so it fell through `char_to_winansi`'s generic
   passthrough into the `?` fallback. Fixed by adding explicit
   mappings for the common cp1252 0x80-0x9F symbols (see above).
2. **Every non-ASCII character rendered as mojibake (`ï¿½`).** The
   content stream was built as a Rust `String`, and WinAnsi-encoded
   bytes (e.g. the bullet's `0x95`) are not valid UTF-8 on their own —
   routing them through `String::from_utf8_lossy` silently replaced
   each one with the 3-byte UTF-8 replacement-character sequence
   before it ever reached the PDF stream. Fixed by changing
   `PageBuilder`'s content buffer from `String` to `Vec<u8>` and
   splicing WinAnsi-encoded bytes in directly, never through a UTF-8
   round trip. A related double-conversion bug in the code-block
   drawing path (which converted to WinAnsi bytes once itself, then
   let `draw_line` convert *again*) was fixed the same way.

Both fixes are covered by dedicated unit tests
(`char_to_winansi_maps_the_bullet_used_by_prefix_lines_to_its_real_cp1252_byte`)
and were re-verified visually after the fix (a real generated PDF,
containing a bullet, an em dash, curly quotes, café/naïve-style
accented Latin, and Turkish-substituted text, rendered correctly with
no mojibake anywhere).

## Whiteboard Snapshot

A `whiteboardNote` block is exported as its title (`[Whiteboard:
<title>]`) followed by a real embedded image of its cached thumbnail
PNG, when one exists — reusing the exact same `build_image_stream`
path as a regular image block. If no thumbnail exists yet (a
whiteboard that's never been opened and drawn on), only the title
reference line is emitted — no broken/placeholder image.

## Output and UI

Like every other Document Tools command, `page_to_pdf` writes its
output to the sandboxed `document_tools_output` directory (never a
browser download, unlike the other four page-export formats) and
returns a `DocumentToolOutput` (`relativePath`/`fileName`/`sizeBytes`).
The export menu shows the resulting file name with **Open** and
**Reveal in Finder** actions — the same generic
`open_document_tool_output`/`reveal_document_tool_output` commands
every other Document Tools output already uses. Closing and reopening
the export menu clears any previous PDF result.

## Validation

`write_job_output` writes atomically (temp file + rename); `validate_pdf_bytes`
(reused from the rest of Document Tools) checks the real `%PDF-`
signature and size ceiling before any output is trusted elsewhere in
the app. Every Rust unit test reopens its generated PDF with `lopdf`'s
own parser (`Document::load_mem`) and asserts real structure — page
count, `MediaBox` dimensions, `Annots` presence for links — not just
"bytes were returned." Beyond that machine-checked coverage, a real
PDF was generated by this code, written to disk, and independently
verified twice: with `file` (libmagic, unrelated to `lopdf`, reporting
"PDF document, version 1.5, N pages") and by rendering it to an image
via `qlmanage -t` (macOS's real QuickLook/PDFKit engine) — the same
process that caught the two bugs above.

## Known Gaps

- **No font embedding** — see "Fonts and the WinAnsiEncoding
  Limitation" above; this is the main honest scope trade-off of this
  slice.
- **Simple table layout**: even column widths, no column-width
  hints, no cell merging, no per-cell background/alignment beyond
  left-aligned text.
- **No headers/footers/page numbers.**
- **No custom margins/theme** — a fixed, professional-looking light
  layout (A4 default, Letter optional), matching the directive's "print
  CSS, light theme regardless of app dark theme" requirement without
  building a full print-CSS-equivalent configuration surface.

## Testing

- `src-tauri/src/document_tools/page_to_pdf.rs`'s own `#[cfg(test)]`
  module — 16 Rust unit tests: a real PDF that reopens with the
  expected page count, an empty page still producing one valid page,
  long content flowing onto a second page, Letter page size producing
  the right `MediaBox`, a table and code block rendering without
  error, a link run producing a real `/Annots` entry, an embedded
  image producing a real XObject, Turkish-specific letters substituted
  without corrupting the PDF, the bullet-glyph regression test above,
  WinAnsi mapping correctness for both substituted and
  Latin-1-representable Turkish letters, PDF string escaping, word-wrap
  never exceeding its max width, and oversized/invalid image
  rejection.
- `src/lib/pageExport/__tests__/pdfDrawPlan.test.ts` — 15 Vitest unit
  tests covering the TypeScript draw-plan builder: heading/paragraph
  ordering, heading-level clamping, style/link runs, real incrementing
  numbered-list counters (including reset-on-interruption and
  per-parent isolation for nested lists), checklists, code-block line
  splitting, table cell runs, dividers, unresolvable-image fallback,
  attachment reference labels, whiteboard references (with and without
  a thumbnail), and confirming no attachment UUID or file path ever
  appears in the output.
- `e2e/pageExport.spec.ts` — 2 new Playwright tests (plus the existing
  suite updated for a fifth format): PDF generation producing a real
  output file with Open/Reveal actions, and the previous PDF result
  clearing when the export menu is closed and reopened.
