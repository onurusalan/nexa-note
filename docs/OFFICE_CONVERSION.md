# NexaNote Office Conversion

## LibreOffice Detection — Implemented

`src-tauri/src/document_tools/libreoffice.rs`'s
`check_libreoffice_availability` command, surfaced as a status line in
the "Office Conversion" section of `/document-tools`
(`DocumentToolsHomeView.tsx`). No installation, no Homebrew, no
download, no `sudo` — this module only ever *looks*.

### Detection Policy

- **Only one, fixed, hardcoded path is ever checked**:
  `/Applications/LibreOffice.app/Contents/MacOS/soffice`. There is no
  argument to this command at all — the frontend cannot influence
  which path gets probed, let alone execute an arbitrary one.
- The candidate path is required to be a regular file, then
  `canonicalize`d and verified to still resolve inside
  `/Applications/LibreOffice.app` — a symlink-escape defense that's
  moot for a hardcoded constant today, but kept for the same reason
  `attachments.rs`'s `verify_path_within_root` re-validates
  server-generated paths: cheap, real defense-in-depth, not
  theoretical hardening against a threat that can't currently occur.
- If present, `soffice --version` is run with a 10-second timeout (a
  background thread + `mpsc::recv_timeout`, since `std::process` has
  no built-in timeout) and its real stdout is parsed for a version
  token (`"LibreOffice 7.6.4.1 ..."` → `"7.6.4.1"`).
- **Real self-test** (optional, `run_self_test_flag: true`): builds a
  genuinely valid minimal DOCX in memory (`[Content_Types].xml`,
  `_rels/.rels`, `word/document.xml` — via the `zip` crate, already a
  dependency, `CompressionMethod::Stored` needs no extra codec
  feature), writes it to a fresh temp directory, and runs a real
  `soffice --headless --convert-to pdf` conversion against it with an
  isolated `-env:UserInstallation` profile (so it can never touch the
  real user's LibreOffice profile/settings), verifying the resulting
  file is non-empty and starts with a real `%PDF-` signature. The
  entire temp directory (input DOCX, isolated profile, output PDF) is
  removed afterward regardless of outcome — nothing from this
  self-test is ever committed to Git, ever persisted, or ever visible
  to the user.
- Four honest states, never a fake "checking forever" or a silently
  wrong "ready": `ready` (found, versioned, self-test passed if
  requested), `unavailable` (not present), `unsupported_version`
  (present but `--version` failed/unparseable), `self_test_failed`
  (present and versioned, but the real conversion failed). Raw
  `stderr` from `soffice` is never shown to the user.

### Real Finding on This Development Machine

**`/Applications/LibreOffice.app` does not exist, `soffice` is not on
`PATH`.** Confirmed directly (`ls`/`which`) at the start of this
session, and again via this feature's own real detection logic (the
Rust test `reports_unavailable_when_not_installed_at_the_known_path`
asserts the real `check_libreoffice_availability()` call returns
`Unavailable` on *this* machine specifically, not a mocked
assumption). This is why DOC/DOCX-to-PDF conversion (the next logical
phase) is **not implemented this session** — building it without ever
being able to generate and validate a single real converted PDF would
violate this project's own "never claim a feature works based only on
unit tests" / "never report DOCX to PDF complete without generating
and validating a real local PDF" rules. See
[SESSION_HANDOFF.md](SESSION_HANDOFF.md) for the exact status.

## DOC/DOCX to PDF — Not Started (Blocked for Real Verification)

Detection above is real and complete; the actual conversion command
(headless `soffice --convert-to pdf` against a user-selected DOC/DOCX,
with the same isolated-profile/timeout/atomic-output pattern the
self-test above already establishes) is not implemented, since it
could not be exercised against a real LibreOffice install in this
environment. The self-test's own conversion invocation pattern is
already the correct template to extend from when LibreOffice becomes
available — see `run_self_test` in `libreoffice.rs`.

## Text-Focused PDF-to-DOCX — Not Started

Not blocked by LibreOffice (pure `lopdf`/PDF.js text extraction + a
separate DOCX-writing library) — a real candidate for a future slice
regardless of this machine's LibreOffice availability. See
[PDF_TO_DOCX.md](PDF_TO_DOCX.md).
