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
- Later phases (attachments, PDF) will add a narrowly-scoped `fs` and/or
  `dialog` plugin permission, restricted to the app data directory plus
  dialog-selected paths — not a general filesystem allowlist.
- Every added capability must be justified in the relevant phase's plan
  (see [FEATURE_ROADMAP.md](FEATURE_ROADMAP.md)) rather than granted
  speculatively.

## Path Traversal Prevention

- User-supplied filenames are never used to construct a filesystem path
  directly (see [FILE_STORAGE.md](FILE_STORAGE.md) — on-disk names are
  always `<uuid>.<ext>`).
- Any path built from a relative path stored in SQLite is resolved and then
  verified to still be inside the expected root directory (canonicalize +
  prefix-check) before any read/write/delete, to defend against a
  corrupted or tampered `relative_path` value.
- No feature accepts a raw absolute path from user input for read/write
  purposes; import/export always goes through native OS file pickers, whose
  selected path is used once, immediately, and not persisted as an
  absolute path in the database.

## Safe File Import

- Imported files are hashed and copied into `attachments/` (see
  [FILE_STORAGE.md](FILE_STORAGE.md)) rather than referenced in place, so a
  later change/deletion of the original file cannot corrupt app state.
- File size limits are enforced before/while copying to avoid unbounded
  disk usage from a single import (exact limit TBD in Phase 3 design).
- Import is a copy operation only; NexaNote never executes, evaluates, or
  auto-opens an imported file's contents outside its intended
  viewer/renderer (e.g. PDF.js for PDFs).

## MIME-Type Validation

- MIME type is determined from actual file content/magic bytes where
  practical, not trusted solely from the file extension or
  browser-reported type, before an attachment is accepted and categorized.
- Only an explicit allowlist of supported types (images, PDF, common
  document formats) is accepted in Phase 3; anything else is stored as a
  generic binary attachment without being fed to a specialized
  parser/renderer.

## Database Transaction Safety

- Multi-step writes (e.g. moving a page and reindexing siblings, or
  deleting a page and its attachments) are wrapped in SQLite transactions
  so a crash mid-operation cannot leave partial/inconsistent state.
- WAL mode is used for durability and to reduce reader/writer contention
  within the single-process app.
- `PRAGMA foreign_keys = ON` is enabled on every connection so cascade
  rules in the schema are actually enforced, not just documented.

## Backup Protection

- Backups (see [FILE_STORAGE.md](FILE_STORAGE.md)) live inside the app data
  directory by default, inheriting the same OS-level file permissions as
  the live database — no separate, weaker-permissioned location.
- Restore requires explicit user action and an integrity check
  (`PRAGMA integrity_check`) on the candidate backup before it replaces
  live data; a failed check blocks the restore rather than silently
  proceeding.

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
