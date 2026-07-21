# NexaNote — Dependencies

License information below reflects general public knowledge of each
project as of this writing and **should be re-verified against each
package's actual `LICENSE` file at install time**, since licenses can change
between versions. Nothing here is legal advice.

## Installed Now (Step 1 base + Phase 1A additions)

| Package | Intended Use | License | Acceptable for Private Personal Project? | Notes |
|---|---|---|---|---|
| `@tauri-apps/api` | Frontend↔Rust bridge | MIT/Apache-2.0 | Yes | Core Tauri package. |
| `@tauri-apps/cli` | Build/dev tooling | MIT/Apache-2.0 | Yes | Dev dependency. |
| `@tauri-apps/plugin-opener` | Open links/files with OS default app | MIT/Apache-2.0 | Yes | Default scaffold plugin. |
| `react`, `react-dom` | UI rendering | MIT | Yes | |
| `typescript` | Type checking | Apache-2.0 | Yes | |
| `vite`, `@vitejs/plugin-react` | Dev server/bundler | MIT | Yes | |
| Rust: `tauri`, `tauri-build` | Desktop shell/runtime | MIT/Apache-2.0 | Yes | |
| Rust: `serde`, `serde_json` | Serialization | MIT/Apache-2.0 | Yes | |
| `@tauri-apps/plugin-sql` (installed `^2.4.0`) | Official SQLite access from the frontend | MIT/Apache-2.0 | Yes | Installed in Phase 1A. Production `SqlDriver` implementation. |
| Rust: `tauri-plugin-sql` (installed `2.4.0`, `sqlite` feature) | Official SQLite access, Rust side | MIT/Apache-2.0 | Yes | Installed in Phase 1A; registered in `src-tauri/src/lib.rs`. Only `sql:default` + `sql:allow-execute` capabilities granted (see docs/SECURITY.md) — no network-related permission requested. |
| `zod` (installed `^4.4.3`) | Runtime validation | MIT | Yes | Installed in Phase 1A for domain schemas and row validation. |
| `vitest` (installed `^3.2.7`) | Unit/repository testing | MIT | Yes | Installed in Phase 1A. |
| `@types/node` (installed `^26.1.1`) | Type definitions for `node:sqlite`/`node:fs`/`node:os`/`node:path` used by the **test-only** SQLite driver | MIT | Yes | Dev dependency; never shipped in the production bundle (Vite only bundles what's reachable from `src/main.tsx`, which does not import the test driver). |
| `eslint`, `typescript-eslint`, `@eslint/js` | Linting | MIT | Yes | Installed in Phase 1A to satisfy the `npm run lint` requirement; minimal flat-config setup, no React-specific plugins added yet. |
| `react-router-dom` (installed `^7.18.1`) | Client-side routing (`/`, `/page/:pageId`) | MIT | Yes | Installed in Phase 1B. |
| `zustand` (installed `^5.0.14`) | Ephemeral UI state (sidebar/panel collapse, expanded tree ids) + local data-refresh version counters | MIT | Yes | Installed in Phase 1B — not used as a source of truth for page data, per architecture rules. |
| `lucide-react` (installed `^1.25.0`) | Icons | ISC | Yes | Installed in Phase 1B. SVG icon set rendered inline; no remote icon fetching. |
| `tailwindcss` + `@tailwindcss/vite` (installed `^4.3.3`) | Utility CSS | MIT | Yes | Installed in Phase 1B (Tailwind v4, CSS-first config via `@theme` in `src/App.css` — no separate `tailwind.config.js` needed). |
| `@testing-library/react` (`^16.3.2`), `@testing-library/jest-dom` (`^6.9.1`), `@testing-library/user-event` (`^14.6.1`), `jsdom` (`^27.0.1`) | Component/integration testing | MIT | Yes | Installed in Phase 1B as dev dependencies. |
| `@blocknote/core` (installed `0.51.4`) | Block editor engine (schema, transactions, document model) | **MPL-2.0** (verified against the package's own `LICENSE` file at install time) | Yes | Installed in Phase 2A. Only core is used — no XL/AI/commercial packages. See "BlockNote Licensing" below. |
| `@blocknote/react` (installed `0.51.4`) | React bindings (`useCreateBlockNote`, default menu/toolbar components) | **MPL-2.0** | Yes | Installed in Phase 2A. |
| `@blocknote/shadcn` (installed `0.51.4`) | shadcn-styled `BlockNoteView` (chosen over `@blocknote/mantine` for visual consistency with the app's existing Tailwind/shadcn-style UI primitives, and over `@blocknote/ariakit` which is a newer/less-established option) | **MPL-2.0** | Yes | Installed in Phase 2A. Ships its own scoped CSS (`@blocknote/shadcn/style.css`); does not require adopting shadcn's full theming system — see docs/EDITOR_ARCHITECTURE.md "Visual Design". |
| `@playwright/test` (installed `1.61.1`) | Browser-level (WebKit) test suite for editor keyboard/CSS/overlay behavior that jsdom cannot verify | Apache-2.0 | Yes | Installed in Phase 2B. WebKit browser binary downloaded via `npx playwright install webkit` (not committed to the repo; `~/Library/Caches/ms-playwright`, machine-local). WebKit chosen over Chromium/Firefox as the closest available engine to Tauri's macOS WKWebView — see docs/EDITOR_ARCHITECTURE.md "Browser Test Fixture and Playwright Suite". |
| `pdfjs-dist` (installed `6.1.200`) | Local, offline PDF rendering/text-extraction engine (Mozilla's official PDF.js distribution) | **Apache-2.0** (verified against the package's own bundled `LICENSE` file) | Yes | Installed in Phase B. Lazily dynamic-imported (`src/lib/pdf/loadPdfjs.ts`) — see docs/PDF_ARCHITECTURE.md "Lazy Loading". Worker bundled locally via Vite's `?url` import, never a CDN — see "PDF.js Worker Configuration" in that same document. |

**Rust (`src-tauri/Cargo.toml`), added Phase 2C1**:

| Package | Use | License |
|---|---|---|
| `image` (`0.25`, default-features disabled, `png`/`jpeg`/`gif`/`webp` features only) | Real content-based image decode/validation, dimension extraction | MIT/Apache-2.0 |
| `sha2` (`0.10`) | SHA-256 hashing for attachment deduplication | MIT/Apache-2.0 |
| `uuid` (`1`, `v4` feature) | Random staging filenames | MIT/Apache-2.0 |

**Rust (`src-tauri/Cargo.toml`), added Phase A**:

| Package | Use | License |
|---|---|---|
| `rusqlite` (`0.32`, `bundled` feature) | Dedicated single-connection SQLite access for `src-tauri/src/db.rs`'s multi-statement transactional commands, structurally independent of `@tauri-apps/plugin-sql`'s connection pool — see [PERSISTENCE_ARCHITECTURE.md](PERSISTENCE_ARCHITECTURE.md) | MIT |
| `chrono` (`0.4`, default-features disabled, `clock` feature only) | Formats Rust-written timestamps identically to JS's `Date.prototype.toISOString()` (millisecond precision, `Z` suffix) so rows written by either connection satisfy the same `isoTimestampSchema` | MIT/Apache-2.0 |

`rusqlite`'s `bundled` feature compiles SQLite directly into the binary
(no system SQLite library dependency), matching the fully-offline,
no-external-dependency posture the rest of the app already has — it does
**not** introduce a second, differently-versioned SQLite engine risk in
practice, since both connections operate on the same on-disk file under
SQLite's own file-level locking (WAL mode), not through any shared
in-process state.

**Rust (`src-tauri/Cargo.toml`), added Phase B**:

| Package | Use | License |
|---|---|---|
| `zip` (`8.6.0`, default-features disabled) | Originally read-only (see docs/PDF_ARCHITECTURE.md "Supported Generic File Formats"); this session also uses its `ZipWriter` (write-side, `CompressionMethod::Stored` — needs no decompression codec feature) to build a genuinely valid minimal DOCX in-memory for the LibreOffice detection self-test — see docs/OFFICE_CONVERSION.md | MIT |
| `typed-path` (`0.12.3`, transitive dependency of `zip`) | Path handling used internally by `zip` | MIT OR Apache-2.0 |

Both verified against their own `Cargo.toml` `license` field in the local
crate registry cache before use, per this project's licensing policy.

`@tauri-apps/plugin-dialog` (JS) was installed, then **removed** during
Phase 2C1 — see docs/ATTACHMENT_ARCHITECTURE.md "Filesystem Access Model"
for why it turned out to be unnecessary (BlockNote's own upload UI
already uses a plain `<input type="file">`, which WKWebView delegates to
the real native picker with no extra Tauri permission needed).

**Rust (`src-tauri/Cargo.toml`), added Phase C**:

| Package/feature | Use | License |
|---|---|---|
| `rusqlite` `backup` feature (existing dependency, new feature flag) | Binds SQLite's own online backup API (`sqlite3_backup_*`) for a consistent snapshot of the live WAL-mode database — see docs/BACKUP_AND_RECOVERY.md "Consistent SQLite Backup" | MIT (no change to `rusqlite`'s own license; enabling an existing crate's feature) |

**No new Cargo dependency was added for `.nexabackup` archive writing** —
the existing `zip` dependency (installed Phase B, read-only until now)
already supports writing with the `Stored` (uncompressed) compression
method without any additional feature flag, since `Stored` requires no
compression codec. See docs/BACKUP_AND_RECOVERY.md "Backup Package Format"
for why uncompressed archives were an acceptable, dependency-minimizing
choice for this phase.

**No new npm dependency was added in Phase C.** Version history, recovery
drafts, and backups are built entirely on already-installed infrastructure:
Zod (schema validation), the existing `SqlDriver`/`AtomicPageOperations`
pattern, and the Web Crypto API (`crypto.subtle.digest`, built into every
JS runtime this project targets — Tauri's WebView and Node's test
environment both provide it) for `src/lib/versionHash.ts`'s SHA-256
hashing, mirroring the same formula implemented independently in Rust via
the already-installed `sha2` crate.

**Note on `node:sqlite`**: the test-only SQLite driver
(`src/db/testing/nodeSqliteDriver.ts`) uses Node's **built-in**
`node:sqlite` module — not an npm package, so it has no separate license
entry, but it is worth noting it is still an experimental Node API as of
this writing (Node 22+). It is never imported from production code.

## `@excalidraw/excalidraw` (Offline Whiteboards)

Installed for the whiteboard feature (see
[WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md) for the full
audit). `^0.18.1`, **MIT** license, React peer range
`^17.0.2 || ^18.2.0 || ^19.0.0` — matches this project's
`react@^19.1.0`. Pulls in `@excalidraw/mermaid-to-excalidraw` as a
dependency (a "text to diagram" feature this app never imports or
exposes); `npm audit` flags stale transitive versions
(`lodash-es`/`chevrotain`/`nanoid`) inside that unused sub-dependency —
not fixed via `npm audit fix --force`, since that would downgrade
Excalidraw itself as a breaking change to patch a code path this app
never reaches. Verified via a real `npm run build` that the mermaid
feature is genuinely lazy (dynamic `import()`, code-split into separate
chunks, never loaded during normal whiteboard use) and via a real
Playwright network audit (including non-ASCII text rendering, the most
likely trigger for any font-loading network call) that **zero external
requests occur** during whiteboard use. No collaboration/live-share
props (`isCollaborating`, `onPointerUpdate`) are ever passed —
Excalidraw has no backend of its own, so omitting them means no code
path can make a live-share call.

**A later session** built out the remaining whiteboard product flow
(Trash UI, theme integration, export/import, page-links, local images,
an embedded page block, thumbnails, built-in templates — see
[WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)) entirely on
top of this same dependency and existing Tauri/attachment
infrastructure — **no new npm package, crate, Tauri capability, or
build-time toolchain requirement was added.**

## Native Speech Bridge (No New Package — a Build-Time Toolchain Dependency)

Offline audio transcription (see
[OFFLINE_AUDIO_TRANSCRIPTION.md](OFFLINE_AUDIO_TRANSCRIPTION.md),
[NATIVE_SPEECH_BRIDGE.md](NATIVE_SPEECH_BRIDGE.md)) adds **no new npm
or crates.io dependency**. It links directly against Apple's own
system `Speech`/`Foundation`/`AVFoundation` frameworks (already present
on every macOS install, no separate license entry needed — same
category as the OS itself) via a small bundled Swift source file
(`src-tauri/native/SpeechBridge.swift`), compiled by `src-tauri/build.rs`
using `swiftc`. This makes **Xcode Command Line Tools** (verified this
session to be sufficient — full Xcode is not required) a new
build-time-only toolchain requirement for anyone building NexaNote from
source on macOS; it was not previously a hard requirement (only
`cargo`/`rustc` and Tauri's own prerequisites were). No cloud speech
SDK (OpenAI/Whisper API, Google Speech-to-Text, Azure Speech, AWS
Transcribe) was installed or considered — all explicitly forbidden per
this project's offline-only requirement.

## `better-sqlite3` (Test-Only — SQLite FTS5 Search Foundation)

Added Phase 14 as a **devDependency only** (`better-sqlite3@^13.0.1` +
`@types/better-sqlite3@^7.6.13`, both MIT). Never imported from
production code — `npm run build`/`npm run tauri build` never reach
`src/db/testing/betterSqliteDriver.ts`, since nothing outside
`src/**/__tests__/` or `src/db/testing/` imports it. Exists solely
because this project's other test-only SQLite driver
(`src/db/testing/nodeSqliteDriver.ts`, wrapping Node's built-in
`node:sqlite`) is compiled **without** FTS5 support at this project's
Node version — verified empirically (`CREATE VIRTUAL TABLE ... USING
fts5(...)` fails with `"no such module: fts5"`). `better-sqlite3` is a
synchronous, actively-maintained native SQLite binding confirmed (via a
direct test) to have real FTS5 support, including correct Turkish/
Unicode `unicode61` tokenization. See
[SEARCH_FTS5_FOUNDATION.md](SEARCH_FTS5_FOUNDATION.md) "FTS5 capability
verification" for the full investigation, including why this app's
actual *production* database (via `sqlx-sqlite`/`tauri-plugin-sql`) was
independently confirmed to have FTS5 compiled in regardless of this
gap in `node:sqlite` — production never depends on `better-sqlite3` at
all.

## `lopdf` (Document Tools — PDF Merge)

Added this session for local PDF manipulation (see
[PDF_TOOLS.md](PDF_TOOLS.md)). `lopdf = "0.44.0"`, **MIT** license,
pure Rust — no system PDF library, no external process, actively
maintained. Chosen over `printpdf` (added, then removed after `cargo
add` revealed a large transitive dependency tree — `azul-layout`,
`taffy`, `hyphenation`, `rust-fontconfig`, and more — all in service of
optional page-layout/typesetting features this app never uses) and
over any `pdfium`/`mupdf`-binding approach (both require either a
prebuilt external rendering binary or GPL-licensed code, neither
acceptable here). Pulls in `aes`/`cbc`/`ecb`/`md-5`/`rand` (for
`lopdf`'s own optional PDF-encryption support, unused by NexaNote yet)
and `rayon` (parallelism, also unused by NexaNote's current single-
threaded usage) as transitive dependencies — all small, well-known,
widely-audited crates, not a concern on the scale `printpdf`'s tree
was.

## BlockNote Licensing (Verified at Phase 2A Install Time)

`@blocknote/core`, `@blocknote/react`, and `@blocknote/shadcn` (all
`0.51.4`) were installed for Phase 2A after inspecting each package's own
`LICENSE` file (not just general knowledge) — all three are **MPL-2.0**,
a weak-copyleft, *file-level* license: it permits closed-source/commercial
use of the combined application, but modifications to MPL-licensed files
themselves must be shared under MPL-2.0 if distributed. For NexaNote (a
personal app, not distributed/sold as a product built on modified
BlockNote source), this is acceptable as-is — no BlockNote source files
were modified; all customization (restricted block schema, save
integration) was done at the public API/extension level. If NexaNote is
ever distributed to others, re-review this before modifying any
`@blocknote/*` source file directly.

**Explicitly not installed**: any `@blocknote/xl-*` package (XL PDF
export, XL email export, XL multi-column, XL AI, XL docx/odt import/
export) — these are marketed as premium/commercial-tier BlockNote
extensions and are out of scope per Phase 2A's prohibited-features list,
regardless of license terms. Also not installed: any AI-related BlockNote
package, and no export-to-PDF/DOCX package of any kind.

## Planned (Not Yet Installed) — Documented for Later Phases

| Package | Intended Use | License | Acceptable? | Restrictions / Notes |
|---|---|---|---|---|
| `pdfjs-dist` (PDF.js) | PDF rendering | Apache-2.0 | Yes | Mozilla project. |
| `@tanstack/react-table` | Table view | MIT | Yes | |
| `@dnd-kit/core` (+ related dnd-kit packages) | Drag and drop | MIT | Yes | |
| `@fullcalendar/react` + core/plugins | Calendar view | MIT (core packages) | Yes, with care | FullCalendar's core and most view plugins are MIT. FullCalendar also sells **premium plugins** (e.g. resource/timeline scheduler views) under a separate commercial license — do not add any FullCalendar "Premium" package without a paid license; stick to standard (dayGrid/timeGrid/list/interaction) plugins, which are free/MIT. |

`uuid` (npm package) was **not** needed: Phase 1A generates page ids via the
built-in `crypto.randomUUID()` (Web Crypto, available in both Tauri's
WebView and Node), avoiding an extra dependency entirely, as the original
plan preferred.

## Purpose Summary (Why Each Is Needed)

- **Tauri 2**: cross-platform native shell with a minimal, capability-scoped
  Rust core — chosen over Electron for smaller binaries and a stricter
  permission model, which fits the "no hidden network requests" requirement.
- **React + TypeScript + Vite**: standard, well-supported SPA stack for the
  webview UI; Vite gives fast local dev builds (still fully offline once
  deps are installed).
- **SQLite + official SQL plugin**: local, file-based, ACID-compliant
  database — the natural fit for "SQLite is the persistent source of truth."
- **BlockNote**: Notion-style block editor with a JSON document model that
  matches the "versioned JSON content" requirement, avoiding building a rich
  text editor from scratch.
- **Tailwind CSS + shadcn/ui**: fast, consistent, accessible UI styling
  without shipping a heavy component library runtime (shadcn/ui components
  are copied into the repo, so there's no ongoing external dependency
  surface for the UI kit itself).
- **Zustand**: minimal state library for transient UI state, deliberately
  avoided as a persistence layer per architecture rules.
- **Zod**: runtime validation at every boundary (DB rows, imported files,
  future IPC), keeping TypeScript types honest.
- **PDF.js**: mature, well-maintained, offline-capable PDF rendering.
- **TanStack Table**: headless table logic for the future database table view.
- **dnd-kit**: accessible drag-and-drop for page tree reordering and future
  board/kanban views.
- **FullCalendar**: full-featured calendar view for the future calendar
  database view.
- **Vitest + Playwright**: fast unit/integration testing colocated with
  Vite, plus real browser/app-level E2E coverage.

## Needed Now vs. Later

- **Needed now (Step 1)**: `@tauri-apps/api`, `@tauri-apps/cli`,
  `@tauri-apps/plugin-opener`, `react`, `react-dom`, `typescript`, `vite`,
  Rust `tauri`/`tauri-build`/`serde`/`serde_json` — already installed by the
  scaffold.
- **Installed in Phase 1A**: `@tauri-apps/plugin-sql` + Rust
  `tauri-plugin-sql`, `zod`, `vitest`, `@types/node` (test-only typings),
  `eslint`/`typescript-eslint`/`@eslint/js`.
- **Installed in Phase 1B**: `react-router-dom`, `zustand`,
  `lucide-react`, `tailwindcss` + `@tailwindcss/vite`,
  `@testing-library/react`/`jest-dom`/`user-event`, `jsdom`. The shadcn/ui
  CLI itself was **not** run — Phase 1B's UI primitives
  (`src/components/ui/Button.tsx`, `IconButton.tsx`, etc.) were hand-built
  in a shadcn-compatible style (Tailwind classes, no runtime dependency)
  rather than generating the full shadcn component set, per the "only the
  components actually needed" guidance; the shadcn CLI remains available
  for later phases if a more complex generated component is needed.
- **Needed later**: PDF.js (Phase 3), TanStack Table + dnd-kit (Phase 5/6),
  FullCalendar (Phase 6). BlockNote was installed in Phase 2A (core only
  — see "BlockNote Licensing" above); `@playwright/test` was installed in
  Phase 2B for browser-level editor tests (a Tauri-WebDriver-based full
  E2E suite, per docs/TESTING_STRATEGY.md "End-to-End Testing", remains a
  later addition).

## Potential Alternatives (For the Record)

- BlockNote → TipTap/ProseMirror directly (more control, much more
  integration work) or Lexical (Meta, MIT license, different ergonomics).
  BlockNote chosen because it's purpose-built for Notion-style block UX out
  of the box.
- FullCalendar → building a custom calendar view (more control, no
  premium-plugin licensing question at all, significantly more effort).
- TanStack Table → AG Grid (more features, but AG Grid's advanced features
  are a paid "Enterprise" tier — avoid unless a specific need justifies
  reassessing).

## Known Risks

- **BlockNote licensing drift**: re-checked and confirmed at Phase 2A
  install time (`0.51.4`, MPL-2.0 core — see "BlockNote Licensing" above).
  Re-verify again before any future BlockNote version bump, since license
  terms and package boundaries can change between versions.
- **FullCalendar premium plugin misuse**: easy to accidentally `npm install`
  a `@fullcalendar/resource-*` premium package by copying an example from
  FullCalendar's docs — Phase 6 implementation must double-check each
  FullCalendar package's license before adding it.
- **Supply-chain drift**: all planned dependencies are widely used
  open-source projects with active maintenance as of this writing, but this
  should be periodically re-verified (`npm audit`, `cargo audit`,
  checking for abandoned packages) rather than assumed permanently safe.
- **shadcn/ui is not a versioned npm dependency**: because components are
  copied into the repo via its CLI, there's no automatic upstream security
  patch flow — updates must be pulled in manually when needed.
