# NexaNote Page Export — Implemented (Markdown, Plain Text, HTML, JSON, PDF, DOCX)

An "Export page" control in the page header (`src/components/pageHeader/PageExportMenu.tsx`,
wired into `PageHeaderActions.tsx` next to Version History), offering six
formats:

- **Markdown (.md)**
- **Plain text (.txt)**
- **HTML (.html)**
- **NexaNote JSON (.json)**
- **PDF (.pdf)** — real, local layout via `lopdf`; see
  [PAGE_TO_PDF_EXPORT.md](PAGE_TO_PDF_EXPORT.md) for the full design.
- **Word (.docx)** — a real, editable OOXML document, reusing the same
  format-agnostic draw plan the PDF exporter consumes; see
  [PAGE_TO_DOCX_EXPORT.md](PAGE_TO_DOCX_EXPORT.md) for the full design.

Unlike the other four formats (a plain browser download), PDF and DOCX
generation both go through Rust and are offered via Open/Reveal, the
same convention every other Document Tools output uses.

## No Tauri IPC — a Plain Browser Download

Unlike every Document Tools command, page export needs no Rust round
trip: the entire page (BlockNote block tree, already loaded in the
browser) is turned into a string client-side, then downloaded via the
exact same zero-capability `triggerDownload` pattern
`src/lib/whiteboard/whiteboardExportImport.ts` already established —
`URL.createObjectURL` on a `Blob`, a synthetic `<a download>` click,
`revokeObjectURL` after a delay. No `dialog`/`fs` Tauri permission is
requested or needed.

## Block-to-Format Conversion (`src/lib/pageExport/exportBlocks.ts`)

Four pure, independently testable functions:

- `pageToMarkdown(title, blocks, attachmentRepository)`
- `pageToPlainText(title, blocks)` (synchronous — never touches
  attachments, since plain text has no way to embed an image anyway)
- `pageToHtml(title, blocks, attachmentRepository)`
- `pageToNexaNoteJson(title, icon, blocks, attachmentRepository)`

Each walks the same `EditorBlock` tree `extractPlainText`
(`src/lib/pageContentCodec.ts`) already walks for FTS input, but
Markdown/HTML preserve real structure instead of flattening to plain
lines: heading levels, bullet/numbered/check list items (including
nesting depth), block quotes, fenced code blocks with language, tables
(header separator row for Markdown, real `<table>` for HTML), dividers,
and inline bold/italic/code/strikethrough/links. Plain text
deliberately never emits Markdown syntax characters — it has its own
inline-to-text walker (`inlineToPlainText`) rather than reusing the
Markdown one and stripping syntax after the fact.

### Images: Self-Contained `data:` URI Embedding, Not a Companion Folder

A real scope simplification from the originating directive's "relative
attachment folder, stable file names": images are resolved through the
same attachment pipeline `src/lib/blocks/imageBlock.tsx` already uses
(`parseAttachmentUri` → `attachmentRepository.getAttachmentById` →
`resolveAttachmentDisplayUrl` → `fetch` → `FileReader.readAsDataURL`)
and embedded directly as `data:` URIs in the Markdown/HTML output. If
an attachment can't be resolved (deleted, moved, or — in this app's
test environment — no real Tauri asset protocol available), the
exporter degrades to a `[Image unavailable]` placeholder rather than
throwing and failing the whole export.

This was chosen over building a real "export folder + relative image
paths" flow because: (1) it's genuinely simpler — no destination-folder
picker, no relative-path rewriting, no partial-write cleanup if only
some images copy successfully; (2) it's arguably *more* portable — a
single `.md`/`.html` file has nothing that breaks if it's copied
elsewhere alone. PDF, generic file, audio, and whiteboard blocks are
referenced by name/caption only (`[PDF: report.pdf — Q1 report]`-style
text), matching `extractPlainText`'s own existing treatment of those
block types — meaningfully "embedding" a PDF or an audio player in
Markdown/plain text isn't representable anyway.

### NexaNote JSON's Attachment Manifest

`pageToNexaNoteJson` returns `{ version: 1, page: { title, icon },
blocks, attachmentManifest }`. The manifest is built from real
`Attachment` records but only ever includes `id`, `kind`,
`originalName`, `mimeType`, `sizeBytes` — never `relativePath`,
`sha256`, or any other internal/filesystem detail, per the directive's
"no absolute path persistence / no database internals in exports"
requirement. An attachment that fails to resolve is silently omitted
from the manifest rather than failing the whole export.

### HTML Safety

The HTML exporter escapes all user text (`escapeHtml`), never emits a
`<script>` tag, and only allows `http:`/`https:`/`nexanote:` link
`href`s through as real hyperlinks — anything else (e.g. a
`javascript:` URI smuggled into stored content) is rewritten to `href="#"`.
Every element the exporter builds is a hand-written literal with no
user-controlled attribute *names*, so there is no `onXxx=` handler
injection surface to defend against in the first place.

## Known Gaps

- **Page-to-PDF and Page-to-DOCX are both now implemented** — see
  [PAGE_TO_PDF_EXPORT.md](PAGE_TO_PDF_EXPORT.md) and
  [PAGE_TO_DOCX_EXPORT.md](PAGE_TO_DOCX_EXPORT.md). Each has its own
  honestly documented scope limitations (PDF: no font embedding, ASCII
  substitution for a handful of Turkish letters; DOCX: list markers
  are literal text rather than native Word numbering, headings are
  direct formatting rather than named paragraph styles) — see those
  documents' own "Known Limitations"/"Known Gaps" sections.
- **Export reflects the page's last-*loaded* content snapshot, not
  live in-progress edits in the current editor session.** This is a
  pre-existing characteristic of `PageHeaderActions`' `currentBlocks`
  prop (`src/views/PageView.tsx`'s `loadedBlocks`), shared with Version
  History's own diff-against-current logic — it is set once when the
  page's content finishes loading and is not updated by the editor's
  `onChange`/autosave. In practice: type new content, wait for the
  600ms autosave debounce to persist it, then reopen the page (navigate
  away and back, or reload) before exporting to include it. Fixing this
  would mean changing shared editor/header plumbing that Version
  History also depends on — out of scope for this slice, and not a
  regression introduced by page export.
- No image-folder/relative-path export mode (see "Images" above) —
  images are always embedded as `data:` URIs in Markdown/HTML, never
  written as sibling files.
- No print-CSS specific to the HTML export (e.g. Print-to-PDF via the
  browser's own print dialog is not a supported path for this
  export — the HTML is meant for viewing/opening in another editor).

## Testing

- **Vitest** (`src/lib/pageExport/__tests__/exportBlocks.test.ts`, 16
  tests): every block type's Markdown/HTML/plain-text mapping
  (headings, lists, checklists, quotes, code blocks, dividers, tables,
  links, PDF/file/audio/whiteboard reference text), HTML escaping and
  `javascript:` URI rejection, missing-attachment fallback to
  "[Image unavailable]", and the NexaNote JSON attachment manifest
  (present fields only, absent internal fields, missing-attachment
  omission).
- **Vitest integration** (`src/components/pageHeader/__tests__/PageExportMenu.test.tsx`,
  4 tests): the menu shows all four formats and no PDF/DOCX options;
  choosing Markdown triggers a real `Blob`/`createObjectURL`/anchor
  click with the page title as the file name stem; Escape closes the
  menu without exporting; the control is hidden while page content is
  still loading (mirroring Version History's own loading gate).
- **Playwright** (`e2e/pageExport.spec.ts`, WebKit, 7 tests): the menu
  lists exactly the four implemented formats; Escape closes without
  downloading; exporting Markdown/plain text/HTML/NexaNote JSON each
  captures a *real* Playwright `download` event and asserts on the
  actual downloaded file content (real typed text, persisted through a
  real autosave, then re-loaded via a real client-side page
  reopen — not a mocked stand-in); a real network-request audit.
