# NexaNote — Security

## Local Threat Model

NexaNote is a fully offline, single-user desktop app. There is no remote
attacker in the traditional sense — no server, no network API, no accounts
to compromise. The realistic threat model is:

1. **Malicious or malformed imported files** (an attachment/PDF crafted to
   exploit a parser, or a filename crafted for path traversal).
2. **Local privilege boundary**: another process or user on the same Mac
   attempting to read NexaNote's data directory (mitigated by macOS
   filesystem permissions, and optionally by app-level lock/encryption).
3. **Supply-chain risk** from npm/Cargo dependencies (a compromised package
   reading local files or exfiltrating data over the network).
4. **Accidental data loss** (bugs causing destructive writes/deletes) —
   treated as a security-adjacent concern because data durability is a
   stated requirement.

Out of scope: network attackers, multi-user access control, remote exploits
— because there is no network surface and no remote service.

## Secrets Policy

- No hardcoded secrets, API keys, or tokens anywhere in the codebase —
  there are none to have, since there is no remote service to authenticate
  to.
- If an optional application lock (local passphrase) is implemented later,
  the passphrase itself is never stored; only a salted hash (or a
  KDF-derived key, if local encryption is added) is persisted.
- `.env*` files are gitignored by default even though none are expected to
  exist in a fully offline app, as a defensive default.

## File-System Restrictions

- The app only ever reads/writes inside its own app data directory (see
  [FILE_STORAGE.md](FILE_STORAGE.md)), plus explicit user-chosen locations
  for import (source file the user picks) and export (destination the user
  picks) via native file dialogs — never an arbitrary path constructed from
  user text input.
- Tauri's capability system (`src-tauri/capabilities/`) is configured with
  the minimum permissions needed — no blanket filesystem access scope.

## Tauri Capabilities and Permissions

- Phase 1 requires only: window management (default) and the SQL plugin
  scoped to the app's own database file.
- **Phase 2C1 (local image attachments) added no new `fs:*` or
  `dialog:*` capability at all** — the originally-planned approach (a
  scoped `fs`/`dialog` plugin permission) was superseded once BlockNote's
  own upload UI was confirmed to already use a plain `<input
  type="file">` (WKWebView delegates this to the real native macOS Open
  panel with no Tauri permission needed), and every import source (file
  input, drag-and-drop, clipboard paste) delivers file bytes directly
  over IPC to a Rust command that does its own filesystem I/O — the
  frontend has zero filesystem read/write scope for attachments. See
  [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) "Filesystem
  Access Model" for the full comparison of options considered.
- Phase 2C1 did add an asset-protocol scope
  (`security.assetProtocol.scope` in `tauri.conf.json`, restricted to
  `$APPDATA/attachments/images/**`) and, for the first time, an actual
  CSP (previously `null`) restricting `img-src` to `self` and the Tauri
  asset-protocol origins only — no general remote `https:`/`http:` image
  source is permitted.
- Every added capability must be justified in the relevant phase's plan
  (see [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)) rather than granted
  speculatively.
- **Phase A added no new capability entry** — `create_page_with_content`
  and `restore_page_cascade` (`src-tauri/src/db.rs`) are plain
  `#[tauri::command]`s registered the same way `import_attachment_from_bytes`/
  `reveal_attachment_in_finder` already were; they don't touch the
  filesystem, so no `fs:*`/`dialog:*` permission was ever in scope for
  them. They do add a second `rusqlite` connection to the same database
  file the SQL plugin already has scoped access to — not a new capability,
  the same file, opened a second way for a documented atomicity reason.
- **Phase B added no new capability entry either.** The asset-protocol
  scope was widened to `$APPDATA/attachments/pdf/**` and
  `$APPDATA/attachments/files/**` (same mechanism, more directories, not
  a new permission type), and the CSP gained `worker-src 'self' blob:`
  (PDF.js's locally-bundled worker) and `asset:`/`http://asset.localhost`
  in `connect-src` (PDF.js's internal `fetch()` of the local asset-
  protocol URL). The new `open_attachment_external` command uses the same
  `std::process::Command`-based mechanism `reveal_attachment_in_finder`
  already used — no shell/opener capability was granted for either. See
  [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Capability Changes" and
  "CSP Changes".
- **Phase C added no new capability entry and no CSP change.**
  `save_page_content_versioned`/`create_manual_version`/
  `restore_page_version`/`restore_recovery_draft` use the existing `DbState`
  connection, same as Phase A's commands. The new backup commands
  (`create_backup`, `list_backups`, `verify_backup`,
  `reveal_backup_in_finder`, `delete_backup` — `src-tauri/src/backup.rs`)
  use the same `std::process::Command`-based reveal mechanism and do their
  own filesystem I/O entirely server-side, exactly like the attachment
  commands — no `fs:*`/`dialog:*`/`shell:*` capability was granted. See
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#capability-changes).
- **Offline audio transcription added no `fs:*`/`dialog:*`/`shell:*`/
  `http:*` capability either.** The six new commands
  (`src-tauri/src/speech.rs`) resolve the audio file path server-side via
  the existing `attachments::resolve_attachment_path` (never a
  caller-supplied path), call into the native Speech bridge, and read/
  write only the existing `audio_transcripts` table through the existing
  `DbState` connection. No network capability of any kind was added or
  is reachable from this code path — see "On-Device Speech Recognition
  Guarantee" below and
  [NATIVE_SPEECH_BRIDGE.md](NATIVE_SPEECH_BRIDGE.md).
- **Reading Mode added no new capability entry.** Clicking a real link
  while in Reading Mode calls `@tauri-apps/plugin-opener`'s `openUrl` —
  the `opener:default` capability was already granted (used by
  Reveal-in-Finder/Open-externally attachment actions since Phase B)
  and the npm package was already a direct dependency, simply unused
  in the frontend until this feature. Only real, user-clicked
  `<a href>` URLs already present in saved page content are ever
  passed to it — never a raw `window.open`, and only reachable while
  the content is non-editable (`editable={false}`), not during normal
  editing. See [FOCUS_AND_READING_MODE.md](FOCUS_AND_READING_MODE.md)
  "Internal Links Stay Usable."

## On-Device Speech Recognition Guarantee

`native/SpeechBridge.swift` sets
`request.requiresOnDeviceRecognition = true` unconditionally — there is
no code path anywhere in the Swift bridge, `src-tauri/src/speech.rs`,
`src/repositories/transcriptRepository.ts`, or
`src/hooks/useTranscription.ts` that can flip this flag or fall back to
a network recognizer. If no on-device recognizer exists for a requested
language, the command returns `offline_recognition_unavailable` rather
than silently attempting network recognition. No transcript or audio
byte is ever sent anywhere other than into the local `audio_transcripts`
SQLite row. See
[OFFLINE_AUDIO_TRANSCRIPTION.md](OFFLINE_AUDIO_TRANSCRIPTION.md#offline-only-guarantee).
Dev-console error logging (`src/lib/errorMessages.ts`'s `logDevError`)
never logs transcript text or raw audio — only the safe string error
code, matching the existing convention for every other domain error.

## Path Traversal Prevention

- User-supplied filenames are never used to construct a filesystem path
  directly (see [FILE_STORAGE.md](FILE_STORAGE.md) — on-disk names are
  derived entirely from content hash, e.g. `<sha256>.png`).
- Any path built from a relative path stored in SQLite is resolved and then
  verified to still be inside the expected root directory (canonicalize +
  prefix-check) before any read/write/delete, to defend against a
  corrupted or tampered `relative_path` value — implemented in
  `reveal_attachment_in_finder`/`open_attachment_external`
  (`src-tauri/src/attachments.rs`), which independently re-validate the
  resolved path even though the relative path they resolve is looked up
  server-side, not caller-supplied at all (see next bullet).
- **Phase B strengthened this further**: `reveal_attachment_in_finder`
  and `open_attachment_external` now accept only a stable attachment
  UUID, never a relative path or any path-shaped value — the relative
  path is looked up server-side via a direct query against the shared
  Rust database connection (`src-tauri/src/db.rs`'s `DbState`), then
  canonicalized and root-checked exactly as before. This removes the
  frontend's ability to supply *any* path-shaped string to these
  commands at all, not just well-formed ones.
- No feature accepts a raw absolute path from user input for read/write
  purposes; image import receives file *bytes* directly (not a path) from
  the browser's own file APIs, and the one place a path does cross the
  JS/Rust boundary (none currently — see above) would be canonicalized
  and re-checked, never trusted as-is.
- The attachment reference stored in page content
  (`nexanote://attachment/<uuid>`) carries only a UUID — the actual
  relative path is looked up through the attachment repository, never
  derived from the reference text itself, so the reference is
  structurally incapable of encoding a traversal attempt.
- **Document Tools** (`src-tauri/src/document_tools/`, added this
  session) applies the same discipline in the opposite direction:
  every command's *input* is bytes (`Vec<u8>`), never a path at all —
  there is no "read this path" command anywhere in this module. A
  job's *output* relative path is generated server-side
  (`write_job_output`, a fresh UUID subdirectory per job under
  `document_tools_output`) and is still re-validated via
  `verify_path_within_root` when it comes back into
  `reveal_document_tool_output`/`open_document_tool_output`, even
  though the only real producer of that string is this same module —
  identical defense-in-depth posture to the attachment commands above.
  Output filenames are sanitized (`sanitize_file_name`): every
  character outside `[A-Za-z0-9._ -]` is replaced, which incidentally
  also strips every `/`/`\` a hint could contain, so a `..`-laden
  filename hint becomes an ordinary single path *component* (never a
  distinct `..` path segment) and cannot escape its own job directory.

## Safe File Import

- Imported images/PDFs/generic files are hashed and copied into
  `attachments/{images,pdf,files}/` (see [FILE_STORAGE.md](FILE_STORAGE.md),
  [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md),
  [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md)) rather than referenced in
  place, so a later change/deletion of the original file cannot corrupt
  app state.
- Size limits enforced *before* any bytes are permanently stored, in
  Rust (`src-tauri/src/attachments.rs`), never trusted from any
  frontend-side check alone: images 25 MB + dimension limits (20,000px
  per side, 100,000,000 total pixels, unchanged from Phase 2C1); PDFs
  150 MB; generic files 100 MB (both new in Phase B — see
  [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Size Limits").
- **Phase B**: generic files are additionally screened against a
  signature-based dangerous-binary rejection list (Mach-O, PE, ELF, XAR
  `.pkg`, ISO 9660, Apple Disk Image) before any extension-based
  acceptance logic runs — see [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md)
  "Rejected Formats and Dangerous-Binary Signatures". This is explicit
  defense-in-depth against a renamed executable, not a malware-scanning
  claim.
- Import is a copy operation only; NexaNote never executes, evaluates, or
  auto-opens an imported file's contents outside its intended
  viewer/renderer (the `<img>` tag for images; PDF.js, configured with no
  embedded-JavaScript/launch-action/form-submission support, for PDFs;
  a non-interactive metadata card only — no content rendering at all —
  for generic files).
- No permanent physical deletion of attachment files happens anywhere in
  Phase 2C1 — see
  [ATTACHMENT_ARCHITECTURE.md](ATTACHMENT_ARCHITECTURE.md) "Orphan
  Policy" for why, and what a future cleanup phase would need to add
  safely.

## MIME-Type Validation

- MIME type is determined from actual file content (a real decode via
  the `image` crate — `image::guess_format` + a full
  `load_from_memory_with_format`, not just a magic-byte sniff), never
  trusted from the file extension or browser-reported type, before an
  image attachment is accepted.
- Phase 2C1's explicit allow-list: `image/png`, `image/jpeg`,
  `image/webp`, `image/gif`. Explicitly rejected regardless of extension
  or claimed MIME: SVG (XML-based, a real XSS/script-execution risk if
  ever rendered as markup rather than a raster image — never accepted),
  HEIC/HEIF, TIFF, BMP, ICO, and any other format the `image` crate
  wasn't even compiled with support for (default-features disabled,
  only `png`/`jpeg`/`gif`/`webp` enabled — a second layer of defense
  beyond the explicit MIME check, since unsupported formats aren't even
  in the compiled decoder).
- **Phase B**: PDF and generic-file types are validated the same way —
  real content, never trusted extension/claimed MIME. PDFs: a real
  `%PDF-` signature check (deep structural validation happens in PDF.js
  at render time, the actual authority for "is this really a loadable
  PDF" — see [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "PDF
  Validation"). Generic files: a conservative allow-list
  (txt/md/csv/json/zip/docx/xlsx/pptx), text formats validated by real
  UTF-8/no-NUL-byte content checks, ZIP-based Office formats validated
  by real internal ZIP entry names via the `zip` crate (an arbitrary ZIP
  renamed `.docx` is not trusted as a Word document) — see
  [PDF_ARCHITECTURE.md](PDF_ARCHITECTURE.md) "Supported Generic File
  Formats". Audio, video, and any format outside these explicit
  allow-lists remain unimplemented.

## Database Transaction Safety

- Multi-step writes (e.g. moving a page and reindexing siblings, or
  deleting a page and its attachments) are wrapped in SQLite transactions
  so a crash mid-operation cannot leave partial/inconsistent state.
- WAL mode is used for durability and to reduce reader/writer contention
  within the single-process app.
- `PRAGMA foreign_keys = ON` is enabled on every connection so cascade
  rules in the schema are actually enforced, not just documented.
- **Phase A**: `@tauri-apps/plugin-sql`'s pooled connection cannot
  structurally guarantee that a multi-statement `BEGIN`/.../`COMMIT`
  sequence (issued as separate IPC calls) lands on the same physical
  connection — see [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md)
  for the full risk and fix. The two page mutations where this could
  actually corrupt multi-table state (`createPage`, `restorePage`) now run
  through two narrowly-typed Rust commands
  (`create_page_with_content`, `restore_page_cascade` —
  `src-tauri/src/db.rs`) that hold a dedicated connection's mutex for the
  entire transaction, with no IPC round-trip between `BEGIN` and `COMMIT`.
  Both commands accept only typed, validated input; neither exposes
  arbitrary SQL, and no generic `execute_sql` command exists.
- **Phase C** extends this same dedicated-connection-transaction pattern to
  four more genuinely multi-table operations: `save_page_content_versioned`,
  `create_manual_version`, `restore_page_version`, `restore_recovery_draft`
  (`src-tauri/src/db.rs`) — see
  [VERSION_HISTORY_ARCHITECTURE.md#atomic-save-architecture](VERSION_HISTORY_ARCHITECTURE.md#atomic-save-architecture).
  Same guarantee, same "typed input only, no generic SQL" rule.

## Backup Protection — **implemented Phase C (creation/verification only)**

- Backups (see [FILE_STORAGE.md](FILE_STORAGE.md) and
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)) live inside the app data
  directory by default (`backups/<uuid>.nexabackup`), inheriting the same
  OS-level file permissions as the live database — no separate,
  weaker-permissioned location, and never inside the project repository.
- `backup_records.relative_path` (and the database/archive SHA-256 hashes)
  are validated with the same canonicalize-and-`starts_with` path check
  used for attachments (`verify_path_within_root`) before any filesystem
  access, and are **never returned to the frontend** — `BackupRecordDto`
  (the shape that actually crosses the IPC boundary) has no path/hash
  fields at all.
- Verification (`PRAGMA integrity_check` + `pragma_foreign_key_check` on
  the archived database, plus archive-entry traversal/symlink rejection and
  hash comparison) can be re-run at any time via the "Verify" action; an
  invalid backup is clearly marked and cannot be acted on further beyond
  reveal/delete.
- **Restore requiring explicit user action and a pre-restore integrity
  check is the target design (still accurate for a future restore
  feature) but is not implemented in this phase** — no restore code path
  exists at all, so there is currently nothing that could replace live
  data from a backup, safely or otherwise. See
  [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md#known-limitations).

## Optional Application Lock

- A future, opt-in local passphrase lock is planned (Phase 10): gates
  access to the already-decrypted-on-disk app on launch/resume. This is a
  convenience/privacy screen, not encryption — it does not protect the
  SQLite file from someone with direct filesystem access unless combined
  with the encryption strategy below.
- No lock exists in Phase 1; the app is protected only by standard macOS
  user-account file permissions.

## Optional Encryption Strategy

- A future, opt-in local encryption-at-rest option is under consideration
  (e.g. SQLCipher or OS Keychain-backed key + encrypted file container) for
  users who want the database file itself unreadable without the app's
  passphrase.
- **Uncertainty**: the exact mechanism (SQLCipher swap-in vs.
  filesystem-level encrypted volume vs. per-file encryption in the
  attachments layer) is not decided in Step 1 and needs a dedicated ADR
  before implementation. This is explicitly deferred, not promised as a
  specific technique yet.

## Whiteboard Export Privacy (Phase 11)

The professional whiteboard export dialog (`whiteboardExport.ts`,
`WhiteboardExportDialog.tsx` — see
[WHITEBOARD_EXPORT.md](WHITEBOARD_EXPORT.md)) can produce a file the
user shares outside the app, so it is held to a stricter
no-internal-leakage bar than in-app rendering:

- **No raw internal page URIs**: a page-link card's `nexanote://page/<uuid>`
  link is stripped before export (`stripInternalLinksForExport`) —
  Excalidraw's SVG exporter would otherwise wrap the element in a real
  `<a href="nexanote://page/...">`.
- **No internal asset URLs**: local whiteboard images are referenced
  in the live scene via a Tauri `asset:`/`asset.localhost` URL (see
  "File-System Restrictions" above); SVG export re-resolves each into
  a real, self-contained `data:` URI (`resolveFilesForSafeSvgExport`)
  before the exporter ever runs, so the internal URL never reaches the
  output file. PNG export has no equivalent risk — it rasterizes to
  pixels, so no URL text ever reaches the file.
- **SVG content sanitization**: `sanitizeSvgString` strips any
  `<script>`, `on*=` event-handler attribute, or `<foreignObject>`
  from the serialized SVG before it's written, defense-in-depth on top
  of the upstream prevention above. `auditSvgSecurity` (used in tests)
  additionally flags external `http(s)` references.
- **No network requests**: export renders entirely from the
  already-loaded scene/files snapshot; the only `fetch()` calls
  (inside `resolveFilesForSafeSvgExport`) target same-origin
  `asset:`/`data:` URIs already covered by the existing attachment CSP
  scope, never a remote host — verified in
  `e2e/whiteboardExport.spec.ts`.
- **No new Tauri capability**: downloads use the same `<a download>` +
  `Blob` mechanism every other export in this app already uses (see
  "Export/Import" in
  [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)) — no
  `dialog`/`fs` capability was added.

## Whiteboard Presentation Mode Privacy (Phase 12)

Presentation mode (`WhiteboardPresentation.tsx`,
`PresentationSetupPanel.tsx` — see
[WHITEBOARD_PRESENTATION_MODE.md](WHITEBOARD_PRESENTATION_MODE.md))
never produces an exported artifact, but is held to the same
no-internal-leakage bar in what it renders and stores:

- **No raw internal ids in the UI**: slide titles fall back to `Slide
  N` for an unnamed frame — never the frame's element id or a UUID;
  setup-panel warnings for an invalid frame never surface the raw id
  either.
- **No new Tauri capability, no network, no remote fonts/assets**:
  viewport navigation, thumbnails, and preferences all operate on the
  already-loaded in-memory scene/files snapshot; the only rendering
  primitive used (`exportToBlob`, for thumbnails) is the same one
  Phase 9/11 already audited. Verified end-to-end in
  `e2e/whiteboardPresentation.spec.ts`'s no-external-network test.
- **No scene, revision, or thumbnail persistence**: every
  presentation-mode `updateScene` call is `appState`-only with
  `captureUpdate: CaptureUpdateAction.NEVER`; preferences (overview
  toggle, transition mode, custom order) live in plain `localStorage`,
  never `scene_json`, and never trigger `saveWhiteboardScene` or
  `createAutomaticRevisionIfDue` (see "Zero scene mutation" in
  [WHITEBOARD_PRESENTATION_MODE.md](WHITEBOARD_PRESENTATION_MODE.md)
  for exactly why the autosave hook can't be triggered by a
  viewport-only change).
- **Read-only is real, not cosmetic**: enforced via Excalidraw's own
  `viewModeEnabled`, the same mechanism the library ships for exactly
  this purpose — not an overlay or a `pointer-events` hack, which
  would still leave the underlying canvas editable to anything that
  could dispatch events past it.

## SQLite FTS5 Search Query Safety (Phase 14)

Local search (`src/repositories/searchRepository.ts`,
`src/lib/search/` — see
[SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md)) accepts free-text
user queries and feeds them into an FTS5 `MATCH` expression, the one
place in this codebase where user-typed text influences SQL-adjacent
query syntax rather than a plain parameterized value:

- **No raw FTS5 syntax ever reaches `MATCH`**: every normalized query
  token is individually double-quoted (with embedded quotes escaped)
  by `buildFts5MatchExpression`
  (`src/lib/search/searchQueryNormalization.ts`) before being joined
  into the match expression, and the resulting *string* is still passed
  as a bound parameter (`?`), never string-concatenated into the SQL
  text itself. This neutralizes every FTS5 special operator (`*`, `OR`,
  `AND`, `NOT`/`-`, `NEAR`, parentheses, `column:term` filters) as
  literal search text — a user typing `OR` or `NEAR` searches for that
  literal word, never triggers an operator. Verified with real
  SQL-injection-shaped and FTS5-operator-shaped strings against a real
  FTS5 database in `searchQueryNormalization.test.ts` and
  `searchRepository.test.ts`.
- **No FTS5 query operators are exposed to users in this phase** —
  deliberately plain-text-only semantics; prefix/wildcard search and
  column filters may be considered for a future phase, but only via the
  same quoting discipline, never raw passthrough.
- **Query length is bounded** (`MAX_SEARCH_QUERY_LENGTH`, 200 characters)
  before normalization, and control characters (including newlines/tabs)
  are stripped — an oversized or control-character-laden query can never
  reach FTS5 at all.
- **Snippet rendering never uses HTML**: `snippet()` match markers are
  non-printable ASCII control-character sentinels
  (`SNIPPET_MATCH_START`/`END` in `src/lib/search/searchSnippet.ts`),
  parsed into plain-text ranges — a future results UI highlights matches
  with ordinary React text nodes, never `dangerouslySetInnerHTML`, so
  indexed content containing HTML/script-like text (e.g. a page that
  literally contains `<script>` as prose) can never be interpreted as
  markup.
- **No path/UUID/internal-URI leakage into indexed content**: page
  search text is the same `page_contents.plain_text` already used
  elsewhere (produced by `extractPlainText`, which reads visible
  text/captions only); whiteboard search text
  (`extractWhiteboardSearchText`) reads only `.type`/`.text`/`.name`/
  `.containerId`/`.isDeleted` from scene elements — never `.link` (where
  a page-link card's raw `nexanote://page/<uuid>` URI lives), `.id`,
  `.frameId`, `.customData`, or any coordinate/binary field. Search
  identity itself (`document_key`) is namespaced as
  `"<entityType>:<entityId>"` using the entity's own database row id —
  never an Excalidraw element id, which can legitimately repeat across
  template-cloned whiteboards (see
  [WHITEBOARD_RELEASE_READINESS.md](WHITEBOARD_RELEASE_READINESS.md)
  "Template instantiation and shared element ids").

## Risks That Remain Even When Offline

- **Physical/local access**: anyone with access to the logged-in macOS user
  account (or a filesystem-level backup of it, e.g. Time Machine) can read
  the SQLite file and attachments in plaintext unless/until the optional
  encryption feature is built and enabled.
- **Dependency supply-chain risk**: a compromised npm or Cargo package could
  still read local files or attempt network egress even in an "offline"
  app, since nothing in the OS prevents an installed dependency from
  opening a socket. Mitigation is dependency hygiene (see
  [DEPENDENCIES.md](DEPENDENCIES.md)), lockfile pinning, and periodic
  auditing (`npm audit`, `cargo audit`) — not a hard technical guarantee.
- **Malformed file parsing bugs**: PDF.js or image decoding could have
  vulnerabilities exploitable by a crafted file the user imports themselves
  — mitigated by keeping dependencies current, not by any NexaNote-specific
  sandboxing in Phase 1.
- **No remote wipe / no cloud backup**: because there is deliberately no
  cloud component, a lost/damaged Mac with no local backup taken means lost
  data — this is an inherent tradeoff of the offline-first, no-cloud design
  and should be clearly communicated to the user via in-app backup
  reminders (future UX, not built yet).
