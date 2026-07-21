# NexaNote

A local-first, offline note-taking and whiteboard desktop application
built with Tauri, React, and TypeScript. Every feature — the editor,
whiteboards, audio transcription, PDF tools, backups, and search — runs
entirely on-device against a local SQLite database. No account, no
cloud sync, no network calls required for core functionality.

## Features

- **Block-based editor** — a Notion-style editor (built on
  [BlockNote](https://www.blocknote.dev/)) with images, PDFs, files,
  audio, and tables, autosave, and full version history with recovery
  drafts.
- **Whiteboards** — an infinite-canvas, Miro-style whiteboard built on
  [Excalidraw](https://excalidraw.com/): connectors, frames, built-in
  and user-defined templates, a template gallery, presentation mode,
  local image support, page-link cards, and export/import
  (`.excalidraw`, PNG, SVG).
- **Offline audio transcription** — on-device speech-to-text via
  Apple's native Speech framework, with cancellation support. No cloud
  speech API is used.
- **PDF and document tools** — PDF viewing, merging, splitting,
  organizing, page-to-PDF/DOCX export, and text-focused PDF-to-DOCX
  conversion.
- **Local full-text search** — a SQLite FTS5-backed search engine with
  Turkish/Unicode-aware tokenization, BM25 ranking, and safe snippet
  highlighting across pages and whiteboards.
- **Verified local backups** — on-demand `.nexabackup` archive creation
  with integrity verification, built on SQLite's own consistent online
  backup API.
- **Pages and organization** — a nested page tree, favorites, recents,
  and trash/restore for both pages and whiteboards.

## Tech Stack

| Layer | Technology |
|---|---|
| Shell / native runtime | [Tauri 2](https://tauri.app/) (Rust) |
| UI | React 19, TypeScript, Vite, Tailwind CSS |
| Editor | [BlockNote](https://www.blocknote.dev/) |
| Whiteboard | [Excalidraw](https://excalidraw.com/) |
| Database | SQLite (via `tauri-plugin-sql`), with SQLite FTS5 for search |
| Testing | Vitest (unit/integration), Playwright (browser-level E2E), `cargo test` (Rust) |

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) and npm
- [Rust](https://www.rust-lang.org/tools/install) and Cargo
- Platform-specific Tauri prerequisites — see the
  [Tauri prerequisites guide](https://tauri.app/start/prerequisites/)
- macOS only: Xcode Command Line Tools (required to build the native
  speech-transcription bridge)

### Development

```bash
npm install
npm run tauri dev
```

### Building a release bundle

```bash
npm run tauri build
```

The resulting installable app/bundle is written to
`src-tauri/target/release/bundle/`.

### Running tests

```bash
npm run typecheck        # TypeScript
npm run lint              # ESLint
npm run test               # Vitest (unit/integration)
npx playwright test        # Browser-level end-to-end tests
cargo test --manifest-path src-tauri/Cargo.toml   # Rust
```

## Architecture

This project is developed with detailed, living architecture
documentation in [`docs/`](docs/) — covering the database schema,
persistence model, editor architecture, whiteboard system, search
foundation, security model, backup/recovery design, and more. Start
with [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and
[`docs/SESSION_HANDOFF.md`](docs/SESSION_HANDOFF.md) for a full
development history.

## Privacy

NexaNote is designed to work entirely offline. No user content is
ever sent to a remote server. See
[`docs/SECURITY.md`](docs/SECURITY.md) for the full local threat model
and privacy guarantees.

## License

No license has been declared yet for this project. All rights
reserved unless/until a license is added.
