# NexaNote Document Tools Architecture

A first-class NexaNote workspace section (`/document-tools`, linked from
the sidebar, not hidden inside Settings) for local PDF utilities and
document conversion. Every operation runs entirely on-device — no upload,
no cloud conversion, no remote OCR, no telemetry.

## Bytes In, Bytes Out (No New Filesystem-Access Capability)

Every `document_tools` Tauri command takes `Vec<u8>` (the whole input
file's bytes), never a caller-supplied path — mirroring
`attachments.rs`'s `import_attachment_from_bytes`. The frontend reads a
selected `File` via `file.arrayBuffer()` (the same `<input
type="file">` pattern already used everywhere else in this app) and
sends the bytes over Tauri IPC. This means there is no "give me this
path" command in the entire Document Tools surface — an entire category
of path-traversal/arbitrary-file-access risk simply does not exist here,
at the cost of holding whole files in memory (an accepted trade-off,
given the existing 150 MB `MAX_PDF_SIZE_BYTES` ceiling already used for
PDF attachments — see `src-tauri/src/document_tools/mod.rs`).

### Output: a Dedicated Sandboxed Directory, Never SQLite

A pure bytes-in/bytes-out design can't give the UI a real "Reveal in
Finder" or "Open output," since there is no file on disk to point at.
Every job's *output* is instead written to
`$APPDATA/document_tools_output/<job id>/<file name>` — a fresh,
randomly-generated (`uuid`) subdirectory per job, so two jobs never
collide and a job never overwrites another job's output. Only that
already-validated relative path travels back to the frontend, and back
into `reveal_document_tool_output`/`open_document_tool_output` — the
exact `verify_path_within_root` defense-in-depth pattern
`attachments.rs::resolve_attachment_path` already established (a
caller-supplied relative path is still re-validated against the root
before use, even though the only real producer of that string is this
module's own `write_job_output`).

These output files are **not** attachments — they are never inserted
into the `attachments` table, never referenced from `page_contents`, and
never backed up. They are ephemeral job artifacts the user can Open/
Reveal/discard; if the user wants one to become a real NexaNote
attachment, they must explicitly import it through the existing
attachment pipeline (drag it into a page, or use the existing file
picker) — Document Tools never does this automatically, per the
project's own "avoid adding output to NexaNote automatically" rule.

### Writing Output Atomically

`write_job_output` writes to a `<file>.tmp` path first, then
`fs::rename`s it into place — an atomic move on the same filesystem, so
a reader can never observe a half-written output file.

## Conversion Job State Machine

Every tool in this section shares one job-state shape
(`src/lib/documentTools/jobTypes.ts`):

```
idle → selecting → validating → preparing → processing → finalizing → completed
                                                                      ↘ failed
                                                         → cancelled
```

`ConversionProgress` (`src/components/documentTools/ConversionProgress.tsx`)
renders an indeterminate spinner + stage label for every non-terminal
stage — **never a fake percentage**. Every current `document_tools`
operation (PDF Merge) is a single Tauri IPC round-trip with no
incremental progress signal from Rust, so a real percentage isn't
available to show; a future streaming-progress command (e.g. page-by-
page PDF-to-Images rendering) can extend this same state shape with a
real `current`/`total` pair without changing its meaning.

## Honest UI States

`ToolCard` (`src/components/documentTools/ToolCard.tsx`) renders a tool
either as a real, keyboard-activatable button (a genuinely working
tool) or as a visually distinct, non-interactive "Coming soon" card —
never a disabled-looking button that implies a feature which silently
does nothing. Only **Merge PDFs** is wired to a real tool this slice;
every other card on the Document Tools home screen is honestly labeled
"Coming soon."

## Shared Error Mapping

`src/lib/documentTools/documentToolsErrors.ts`'s `mapDocumentToolError`
maps every Rust plain-string error code (`invalid_pdf`,
`pdf_too_large`, `encrypted_pdf_not_supported`, etc.) to a safe,
user-facing message — mirroring `attachmentService.ts`'s
`mapImportError`. Raw error codes are never shown to the user.

## Per-Tool Documentation

- **PDF Merge**, **PDF Split/Extraction**, **PDF Page Organizer**,
  **Images to PDF**, **PDF to Images**, **PDF Metadata Inspector** —
  see [PDF_TOOLS.md](PDF_TOOLS.md). This completes the entire PDF
  Tools category.
- **LibreOffice detection** — see [OFFICE_CONVERSION.md](OFFICE_CONVERSION.md).
  Real finding: not installed on this development machine.
- **Text-focused PDF-to-DOCX** — see [PDF_TO_DOCX.md](PDF_TO_DOCX.md).
  Not blocked by LibreOffice's absence (a hand-built OOXML writer, no
  new dependency).
- **NexaNote page export** (Markdown/plain text/HTML/NexaNote JSON) —
  see [PAGE_EXPORT.md](PAGE_EXPORT.md). Notably **not** built on this
  module's bytes-in/bytes-out/Tauri-IPC/sandboxed-output foundation at
  all — it needs no Rust round trip, since the source content
  (BlockNote blocks) is already in the browser; it reuses the
  whiteboard export feature's plain-browser-download pattern instead.

## Known Gaps / Deferred Scope

Everything on the Document Tools home screen beyond the PDF Tools
category (now fully complete), LibreOffice detection, and text-focused
PDF-to-DOCX (all complete): DOC/DOCX-to-PDF conversion itself (blocked
on this machine's confirmed LibreOffice absence for real end-to-end
verification). NexaNote page export is now implemented for four of its
six originally-scoped formats (Markdown, plain text, HTML, NexaNote
JSON) — Page-to-PDF and Page-to-DOCX remain a documented gap; see
[PAGE_EXPORT.md](PAGE_EXPORT.md) "Known Gaps".
