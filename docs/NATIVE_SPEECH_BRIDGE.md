# NexaNote Native Speech Bridge

A small, bundled Swift bridge (`src-tauri/native/SpeechBridge.swift`,
compiled and statically linked into the Rust binary by `src-tauri/build.rs`)
exposing Apple's on-device `Speech` framework to Rust. This is what makes
offline audio transcription (`docs/OFFLINE_AUDIO_TRANSCRIPTION.md`)
possible without any cloud speech API. Live dictation is not built on
top of this yet — see that document's "Not Implemented" section.

## Why a Native Bridge At All

The Web `SpeechRecognition` API depends on a remote service on most
platforms and cannot be trusted to stay on-device — unusable under
NexaNote's offline-only requirement. The only viable path to real
on-device recognition is Apple's `Speech` framework
(`SFSpeechRecognizer`) with `requiresOnDeviceRecognition = true`, which
has no Web API equivalent and must be called from native code.

## Feasibility Verification (this session)

Before writing any transcription feature code, a hard feasibility gate
was run against the real toolchain on this machine — not assumed:

1. **Toolchain check**: `xcodebuild -version` failed (only Xcode
   Command Line Tools are installed here, not full Xcode). `swiftc`,
   `swift`, and `xcrun --show-sdk-path` all succeeded directly — Command
   Line Tools alone are sufficient to compile a Swift static library
   with framework dependencies; full Xcode is not required.
2. **Isolated Swift probe**: a minimal `.swift` file importing
   `Foundation`/`AVFoundation`/`Speech` and exporting
   `@_cdecl`-annotated functions was compiled with `swiftc -emit-library`,
   verified via `nm -gU` (symbols exported) and `otool -L` (links
   `Speech.framework`/`Foundation.framework`), and loaded successfully
   from Python via `ctypes.CDLL` — confirming the framework is callable
   outside of an Xcode project.
3. **Isolated Rust↔Swift static-link probe**: a scratch Cargo project's
   `build.rs` compiled the same Swift source with
   `swiftc -emit-library -static -parse-as-library` into a `.a`, linked
   it via `cargo:rustc-link-lib=static=...` plus
   `cargo:rustc-link-lib=framework=Speech` (and `Foundation`,
   `AVFoundation`), and successfully called it from `extern "C"` Rust —
   confirming the FFI ABI and linker flags work end to end before
   touching the real app.
4. **Integrated into the real `src-tauri` crate**: `cargo build` on the
   actual project (not a scratch copy) succeeded with the bridge linked
   in, and a non-privacy-sensitive call
   (`SFSpeechRecognizer(locale:).supportsOnDeviceRecognition` for
   `en-US`) genuinely returned `true` against the real macOS Speech
   framework, with no permission prompt required for that particular
   query.
5. **A real crash, correctly diagnosed**: an early probe of the
   *privacy-sensitive* path (`requestAuthorization`, then real
   transcription) crashed with `SIGABRT` (exit 134). The macOS crash
   reporter (`~/Library/Logs/DiagnosticReports/*.ips`) identified the
   cause precisely: `termination.namespace == "TCC"`, with the message
   "This app has crashed because it attempted to access privacy-sensitive
   data without a usage description. The app's Info.plist must contain
   an `NSSpeechRecognitionUsageDescription` key...". This is expected
   macOS privacy enforcement, not a bridge defect — it directly justified
   adding that key to `src-tauri/Info.plist` (see "Permissions" below).

All ten of the originating brief's hard-gate criteria were met: the
probe compiles, links into the real Tauri app, required frameworks are
present, permissions are packageable via `Info.plist`, on-device
recognition is explicitly and unconditionally enforced
(`requiresOnDeviceRecognition = true`, no fallback branch anywhere),
typed cancellation is possible (`SFSpeechRecognitionTask.cancel()`,
bounded by a 300s timeout in the Swift bridge itself), errors are
mappable to safe string codes, and tests can substitute a fake
(`SpeechEngine` trait, see below) — with real vs. mocked verification
kept honestly distinguishable (see "What Was and Wasn't Verified").

## Architecture

```
Swift (native/SpeechBridge.swift)
  @_cdecl C-ABI functions
      ↓ extern "C" (src-tauri/src/speech.rs)
  NativeSpeechEngine (impl SpeechEngine)
      ↓
  #[tauri::command]s (check_speech_support, transcribe_audio_attachment, ...)
      ↓ invoke()
  src/repositories/transcriptRepository.ts
      ↓
  src/hooks/useTranscription.ts (state machine)
      ↓
  src/lib/blocks/audioBlock.tsx (UI)
```

### Swift Bridge (`src-tauri/native/SpeechBridge.swift`)

Five `@_cdecl` C-ABI functions:

- `speech_free_string(ptr)` — frees a `strdup`'d C string returned by
  `speech_transcribe_file_sync`. Must be called exactly once per
  non-null result; Rust copies the string into an owned `String`
  immediately, then frees the original on every path.
- `speech_authorization_status() -> i32` — maps
  `SFSpeechRecognizer.authorizationStatus()` to a small integer code
  (0=not determined, 1=denied, 2=restricted, 3=authorized).
- `speech_request_authorization() -> i32` — blocks on a
  `DispatchSemaphore` until the OS-driven permission dialog resolves
  (or returns immediately if already determined), then returns the same
  code shape.
- `speech_supports_on_device(locale) -> i32` — `1`/`0`/`-1` (recognizer
  doesn't exist for that locale at all).
- `speech_transcribe_file_sync(path, locale) -> *mut c_char` — the only
  function that performs real recognition. Sets
  `request.requiresOnDeviceRecognition = true` and
  `request.shouldReportPartialResults = false` unconditionally (there is
  no code path, anywhere in this file, that can flip either), blocks on
  a semaphore for the final result with a bounded 300-second timeout
  (cancelling the task on timeout), and returns a `strdup`'d C string or
  `NULL` on any failure.

**Why synchronous/blocking, not callback-based streaming**: Tauri
already dispatches synchronous `#[tauri::command]`s off the main
thread, so blocking here does not freeze the UI. A single blocking call
per file is simpler and has a smaller unsafe-FFI surface than a
streaming callback bridge would — appropriate for "transcribe this one
already-recorded file," not appropriate for live dictation (a separate,
unimplemented feature — see `docs/OFFLINE_AUDIO_TRANSCRIPTION.md`).

### Rust Layer (`src-tauri/src/speech.rs`)

- `trait SpeechEngine` — `authorization_status`, `request_authorization`,
  `supports_on_device`, `transcribe_file`. `NativeSpeechEngine` (real
  FFI calls) is the only implementation used by the actual
  `#[tauri::command]`s; `FakeSpeechEngine` (test-only) lets every
  business-logic branch — attachment validation, conflict detection,
  auth-state handling, DB upsert — be unit-tested deterministically
  without ever touching the real Speech framework. See `speech.rs`'s
  `tests` module (13 tests).
- `preflight_and_check_conflict` / `check_authorization` /
  `upsert_transcript` are deliberately `AppHandle`-free pure DB/logic
  functions, split out specifically so they're unit-testable against a
  plain in-memory `rusqlite::Connection` without a real Tauri app
  context — only file-path resolution
  (`attachments::resolve_attachment_path`) and the actual native call
  need a real `AppHandle`.
- Six `#[tauri::command]`s: `check_speech_support`,
  `request_speech_authorization`, `transcribe_audio_attachment`,
  `get_transcript_for_attachment`, `update_transcript_text`,
  `delete_transcript`.

## Permissions

`src-tauri/Info.plist` — Tauri's macOS bundler merges any file literally
named `Info.plist` next to `tauri.conf.json` into the bundled app's real
`Info.plist` (`tauri-utils`' `MacConfig::info_plist`). Two keys:

- `NSMicrophoneUsageDescription` (added in a prior session, for
  recording — see `docs/AUDIO_NOTES_ARCHITECTURE.md`).
- `NSSpeechRecognitionUsageDescription` (added this session, required —
  see the crash diagnosis above).

Both were verified merged into a real built `.app`'s `Info.plist` via
`plutil -p` — re-run after this session's addition of the Speech key
(see "What Was and Wasn't Verified").

## What Was and Wasn't Verified

Verified for real, against this machine's real toolchain and the real
`src-tauri` crate:

- Compilation (`swiftc`, `cargo build`).
- Linking into the real Tauri binary.
- A real, non-privacy-sensitive Speech framework call
  (`supportsOnDeviceRecognition`) returning a real result.
- `cargo test` (95 tests, including 13 new in `speech.rs`) against
  `NativeSpeechEngine`'s pure-logic siblings and `FakeSpeechEngine`.
- `cargo clippy -D warnings` and `cargo fmt --check` clean.
- The Info.plist merge into a packaged `.app` bundle via `plutil -p`.

**Not performed, and not claimed**: granting the real macOS permission
dialog by clicking it, and running real on-device speech recognition
against real captured audio in the packaged app. Both require
interactive GUI/computer-use tooling this environment does not have.
Every automated test in this codebase (Rust `FakeSpeechEngine`, Vitest
stub/in-memory repositories, Playwright's
`e2e/fixtures/inMemoryTranscriptRepository.ts`) exercises the
surrounding state machine and UI against a deterministic fake, never
the real native bridge — this is stated explicitly here so it is never
mistaken for real-microphone/real-recognition verification. A human
with the packaged app should confirm: the permission prompt appears
with the expected copy, granting it lets a real recording transcribe
correctly, and denying it surfaces the `speech_permission_denied` UI
message.
