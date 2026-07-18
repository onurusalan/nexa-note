# NexaNote Session Handoff

This file tracks cross-session state for autonomous continuation. It must
never contain secrets, database contents, page text, attachment paths, or
other user content — only repository/process state.

## Current status (2026-07-19, offline transcription/dictation continuation session)

- **Branch:** `main` (no remote configured — local-only repository)
- **Working tree:** clean immediately after the commit below
- **Starting HEAD this session:** `6a5254d` ("Add NexaNote local audio
  notes") — verified against real `git log`, not trusted from the
  previous handoff's prose alone.
- **HEAD after this session:** `9768f94` ("Add NexaNote offline audio
  transcription")
- **Current phase:** Phase H (offline audio transcription) now
  complete — see below. Live dictation (a separate feature) was **not
  attempted**: per the originating brief's own instruction not to spend
  the whole session on native-bridge work, and because transcription
  alone (native bridge + full frontend + tests + docs) consumed the
  available scope for this session. Editor-experience phases (Tab/
  indent, alignment, focus mode, find/replace, table CSV import/export,
  table of contents, page metrics) were **not started** this session
  either, for the same reason — they were already not started as of
  the previous handoff.
- **Commits from before this session (context):**
  1. "Add NexaNote version history and recovery" (Phase C)
  2. "Add NexaNote theme system" (Phase D.1)
  3. "Add NexaNote workspace preferences" (Phase D.2)
  4. "Expand NexaNote essential editor blocks" (Phase D.3, table+callout)
  5. "Add NexaNote local audio notes" (Phase G — recording/import/
     playback; transcription explicitly deferred at the time)
- **Commit from this session:**
  6. "Add NexaNote offline audio transcription" (Phase H — see below)

This session started by re-verifying repo state from scratch: confirmed
HEAD (`6a5254d`), clean tree, no remote, and ran the full baseline gate
suite against the tree exactly as the prior session left it before
making any change — all green: 82 Rust, 567 Vitest, 79 Playwright.

## What happened this session

### Phase A — Native Speech feasibility gate (passed)

Before writing any transcription feature code, ran a real (not
theoretical) feasibility gate against this machine's actual toolchain:

1. `xcodebuild -version` failed (only Xcode Command Line Tools
   installed, not full Xcode) — but `swiftc`/`swift`/`xcrun
   --show-sdk-path` all succeeded directly, proving Command Line Tools
   alone are sufficient.
2. A minimal isolated Swift probe (scratch, outside the repo) compiled
   with `swiftc -emit-library`, imported `Foundation`/`AVFoundation`/
   `Speech`, exported `@_cdecl` symbols verified via `nm -gU`/`otool -L`,
   and loaded successfully via Python `ctypes.CDLL`.
3. A scratch Rust `build.rs` compiled the same Swift source to a
   `.a` and linked it via `cargo:rustc-link-lib=static=...` +
   `cargo:rustc-link-lib=framework=Speech` (etc.) — `cargo run`
   successfully called into real Swift code from Rust.
4. Integrated directly into the real `src-tauri` crate: `cargo build`
   succeeded with the bridge linked in, and a real, non-privacy-
   sensitive call (`supportsOnDeviceRecognition` for `en-US`) genuinely
   returned `true` against the real macOS Speech framework.
5. A real crash was hit and correctly diagnosed (not papered over): an
   early probe of the privacy-sensitive path (`requestAuthorization`,
   then real transcription) crashed with `SIGABRT`. The macOS crash
   reporter's `.ips` file (parsed as JSON) identified the exact cause —
   `termination.namespace == "TCC"`, missing
   `NSSpeechRecognitionUsageDescription` — which directly justified
   adding that key to the real `src-tauri/Info.plist`.

All ten of the brief's hard-gate criteria were met — full account in
`docs/NATIVE_SPEECH_BRIDGE.md`.

### Phase B — Offline audio transcription (implemented, tested, documented, committed)

- **Native bridge**: `src-tauri/native/SpeechBridge.swift` (5 `@_cdecl`
  functions), compiled and statically linked by a rewritten
  `src-tauri/build.rs` (macOS-only, invokes `swiftc`).
- **Rust layer**: `src-tauri/src/speech.rs` — a `SpeechEngine` trait
  (`NativeSpeechEngine` real, `FakeSpeechEngine` test-only), six new
  `#[tauri::command]`s, and DB-only pure-logic functions
  (`preflight_and_check_conflict`, `check_authorization`,
  `upsert_transcript`) deliberately split out so they're unit-testable
  against a plain in-memory `rusqlite::Connection` with no `AppHandle`.
  13 new tests, all passing (95 total).
- **No new migration** — `audio_transcripts` (created empty by a prior
  session's migration `0006` specifically for this) already matched
  the exact schema needed.
- **Frontend**: `src/domain/transcript.ts`, new `AppError` subclasses
  in `src/domain/errors.ts`, `src/repositories/transcriptRepository.ts`
  (+ stub + in-memory Playwright fixture), wired into
  `RepositoryContext` as a fourth repository
  (`useTranscriptRepository()`), a state machine
  (`src/hooks/useTranscription.ts`, distinct from audio playback
  state), a "Transcribe audio" action + inline panel on the existing
  audio block (`src/lib/blocks/audioBlock.tsx`), and an editable review
  panel (`src/components/editor/TranscriptReviewPanel.tsx`:
  Save/Insert below/Insert at cursor/Copy/Retranscribe/Discard — never
  auto-inserts).
- **Retranscription protection**: the Rust command refuses to silently
  overwrite a transcript with `is_user_edited = 1`
  (`transcript_user_edited_conflict`); the UI surfaces an explicit
  Replace/Keep prompt.
- **Language support**: English (`en-US`) and Turkish (`tr-TR`)
  initially, each still gated on a live `check_speech_support` call;
  last-used language persists via a dedicated `localStorage` key
  (`src/lib/transcriptionPreferences.ts`).
- **Backup integration**: required zero code changes — verified the
  existing kind-agnostic `backup::tests::
  backup_includes_and_verifies_audio_attachments_alongside_other_kinds`
  test still passes unmodified (it already snapshots the whole SQLite
  file, `audio_transcripts` included).

**Explicitly deferred, documented as known gaps** (see
`docs/OFFLINE_AUDIO_TRANSCRIPTION.md#known-gaps--deferred-scope`):
search-readiness/plain-text extraction of transcripts (would need an
architecture change to `extractPlainText`), create-child-page-from-
transcript, and any duration pre-flight beyond the native bridge's own
300s timeout.

**Live dictation is entirely unimplemented** — no `/dictate` command,
no "Dictate text" action, nothing streams partial results or anchors a
cursor. This is a genuinely separate feature from one-shot file
transcription.

## Gates green after this slice

- `npm run typecheck` — pass
- `npm run lint` — pass
- `cargo fmt --check` — pass
- `cargo clippy --all-targets --all-features -- -D warnings` — pass
- `cargo test` — **95 passed** (up from 82 baseline), 0 failed
- `npm run test -- --run` (Vitest) — **583 passed** (up from 567
  baseline), 52 files
- `npx playwright test` — **83 passed** (up from 79 baseline — 4 new
  transcription specs in `e2e/audioTranscription.spec.ts`)
- `npm run build` — succeeds
- `npm run tauri build -- --debug` — succeeds, producing a real
  `.app`/`.dmg`. Verified two things directly against the real
  artifact, not assumed:
  - `plutil -p .../NexaNote.app/Contents/Info.plist` shows both
    `NSMicrophoneUsageDescription` and
    `NSSpeechRecognitionUsageDescription` with the expected text.
  - `nm src-tauri/target/debug/nexa-note | grep speech_` shows all five
    `speech_*` bridge symbols actually present in the built binary.

## What was and wasn't verified (read this before claiming more than was done)

**Verified for real**: Swift compilation, static linking into the real
Tauri binary, a real non-privacy-sensitive Speech framework call
returning a real result, the Info.plist merge into a packaged `.app`,
and the presence of the bridge's exported symbols in the built binary.

**Not performed, and not claimed anywhere in this codebase or its
docs**: granting the real macOS permission dialog by clicking it, and
running real on-device speech recognition against real captured audio
in the packaged app. Both require interactive GUI/computer-use tooling
this environment does not have. Every automated test (Rust
`FakeSpeechEngine`, Vitest stubs, Playwright's
`inMemoryTranscriptRepository.ts`) uses a deterministic fake — never
the real native bridge. Full detail in
`docs/NATIVE_SPEECH_BRIDGE.md#what-was-and-wasnt-verified`.

If you have terminal + GUI access to this Mac, the manual checklist
worth running is: launch
`src-tauri/target/debug/bundle/macos/NexaNote.app` (or `npm run tauri
dev`), create a page with an audio note (record or import), click the
transcription toggle (Captions icon) → **Transcribe audio**, confirm
the real macOS Speech Recognition permission dialog appears (with the
usage description text above), grant it, confirm a real transcript
appears in the review panel, edit and Save it, then click **Transcribe
audio** again on the same block to confirm the Replace/Keep conflict
prompt appears instead of silently overwriting your edit.

## Next immediate action

Two independent directions remain, both untouched this session:

1. **Live dictation** (a separate feature from transcription — see
   `docs/OFFLINE_AUDIO_TRANSCRIPTION.md`'s "Known Gaps" for exactly
   what's not built): streaming partial results, cursor anchoring
   (page/session/block tracking), deterministic partial-result
   deduplication, direct-insert vs. review modes, optional spoken
   punctuation. The native bridge's blocking, one-shot design
   (`speech_transcribe_file_sync`) is not reusable as-is for dictation
   — a streaming callback-based Swift bridge function would be needed
   in addition to the current one, not instead of it.
2. **Editor-experience phases** (independent of audio/speech work
   entirely): context-aware Tab/indent, text alignment, centered vs.
   left content-column preference, focus/reading mode (Cmd+Shift+F),
   find/replace (Cmd+F), professional table CSV import/export, table of
   contents, page metadata/writing statistics. None of these have any
   dependency on the transcription work above; either can be picked up
   first.

Do not re-attempt the custom callout block — see
`docs/EDITOR_ARCHITECTURE.md`/`docs/EDITOR_FEATURE_AUDIT.md` for the
documented, reproducible cursor-position regression that caused two
prior reverts.

## Safe resume command

```
cd /Users/macbook/Desktop/Projects/Nexa-Note
git status --short   # should be clean
git log -6 --oneline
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
- No background/native process was left running by this session (the
  Swift bridge is a build-time static library, not a running service;
  no `swift`/probe processes were left alive — all scratch probes ran
  to completion in `/private/tmp/.../scratchpad`, outside the repo,
  and that scratchpad is session-isolated)
