# NexaNote PDF to DOCX (Text-Focused) — Not Started

Not implemented this session. Documented here so the intended scope
and constraints are recorded before implementation begins, per this
project's documentation-first policy — this is a plan, not a claim of
completion.

## Scope

Label this feature explicitly as **"PDF to editable DOCX — text
focused"** in any future UI — never claim pixel-perfect conversion.

**Prioritize**: editable text, correct page order, paragraphs, page
breaks, basic headings/lists, basic images where safe, simple tables
only when structure is unambiguous.

**Never promise**: perfect multi-column layout, perfect fonts, perfect
tables, forms, signatures, annotations, complex floating objects, or
exact original appearance.

## Not Blocked by LibreOffice

Unlike DOC/DOCX-to-PDF (see [OFFICE_CONVERSION.md](OFFICE_CONVERSION.md)),
this feature does not need LibreOffice at all — it only needs:

- **Text extraction**: `lopdf::Document::extract_text` (already used
  by the PDF Metadata Inspector's selectable-text check — see
  [PDF_TOOLS.md](PDF_TOOLS.md)) or PDF.js's own text-layer extraction
  (already used by the PDF viewer's search feature,
  `src/lib/pdf/usePdfTextSearch.ts`) for reading order/coordinates/font
  sizes.
- **Scanned-PDF detection**: per-page selectable-text-density heuristics
  (extending the same signal the Metadata Inspector already computes,
  generalized to every page instead of a 3-page sample) — when most
  pages are image-only, the UI must show *"This PDF appears to contain
  scanned pages. Editable text cannot be extracted without OCR,"* never
  silently produce an empty DOCX.
- **DOCX generation**: a maintained, offline, pure-Rust DOCX-writing
  library, not yet evaluated — must be selected the same way `lopdf`
  was (license, version, maintenance status, offline behavior, no
  telemetry) before use, and documented in
  [DEPENDENCIES.md](DEPENDENCIES.md) when chosen.

## OCR Policy

Explicitly deferred, and explicitly **not** cloud-based: no Google,
Azure, AWS, or OpenAI OCR. Local macOS Vision OCR may be investigated
only after this text-focused converter itself is complete and
committed — a separate, later slice, not a prerequisite for shipping
the non-OCR text-focused path.

## Exact Next Task

Evaluate and select a DOCX-writing crate, then implement extraction →
structure-building → DOCX-writing → validation (ZIP opens, required
parts present, XML parses, relationships resolve, non-empty output) as
one coherent vertical slice, mirroring the PDF Tools suite's own
validate-before-commit discipline.
