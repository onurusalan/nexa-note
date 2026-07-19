# NexaNote Transcription Crash Analysis

## Reproduction Status — Read This First

**Real interactive reproduction (recording/importing audio, clicking
Transcribe, granting the real macOS Speech permission dialog, and
observing a real crash) could not be performed in this environment**,
for the same reason documented in `docs/NATIVE_SPEECH_BRIDGE.md`: this
environment has no GUI/computer-use tooling to click an OS permission
dialog. This is an unchanged limitation, not new information.

`~/Library/Logs/DiagnosticReports` was inspected non-destructively for
any real `NexaNote`/`nexa-note` crash report. **None exists.** The only
`.ips` reports present are the two `rust_bridge_probe-*` reports from
the *previous* session's own scratch feasibility probes (a deliberate,
already-diagnosed TCC permission crash, already fixed by adding
`NSSpeechRecognitionUsageDescription` — see `NATIVE_SPEECH_BRIDGE.md`).
There is no crash report from this environment matching the user's
real-world report.

**Therefore the root cause below was identified by rigorous static code
audit against the real source, cross-referenced with well-documented
real-world pitfalls for this exact API shape (`SFSpeechRecognizer`
called synchronously from a non-Cocoa background thread, sharing state
with a Tauri command dispatcher) — not from an observed stack trace for
this specific incident.** Every fix applied below addresses a
concretely verifiable defect in the code as it existed at session start
(commit `6be1109`), not a hypothetical. Where a theory could not be
confirmed as *the* cause (as opposed to *a* real, fixable issue), it is
labeled as such rather than overstated.

## Root Cause (High Confidence, Verified by Reading the Code)

`src-tauri/src/speech.rs`'s `transcribe_audio_attachment_with`, as it
existed at session start, acquired `DbState`'s single shared
`Mutex<rusqlite::Connection>` **once at the top of the function and
held it for the function's entire duration** — including:

1. `check_authorization`, which (if the user hadn't yet decided) calls
   into `speech_request_authorization`, which shows the real macOS
   Speech Recognition permission dialog and blocks on a
   `DispatchSemaphore` **with no timeout at all** until the user
   responds.
2. `engine.transcribe_file`, the actual on-device recognition call,
   bounded at 300 seconds but still a long, synchronous block.

`DbState`'s connection is not private to transcription — it is the
*same* connection every other DB-touching command in the app shares
(`save_page_content_versioned` — autosave — `create_page_with_content`,
`restore_page_cascade`, every backup command, etc.; see
`src-tauri/src/lib.rs`'s `invoke_handler!` list). Holding its mutex for
up to several minutes (unbounded, in the pre-fix permission-dialog
case) means: **any autosave, page load, or other DB operation that
happened to occur anywhere else in the app during that window would
block indefinitely waiting for the same lock.**

This matches the user's report closely: "select Transcribe Audio →
application closes or crashes." A user mid-transcription who keeps
typing (triggering autosave) or navigates to another page would
experience the entire app becoming unresponsive for the remainder of
the permission-dialog-plus-recognition window — which macOS's "app not
responding" force-quit prompt, or a Tauri/WebKit watchdog, would very
plausibly present as the application "closing" or "crashing," even
though the underlying issue is a lock-ordering/scope bug, not a memory-
safety fault. This is a real, verifiable-by-reading-the-code defect
independent of whether it is the *only* contributing cause.

## Fix Applied

`transcribe_audio_attachment_with` was restructured into three phases
(see the function's own doc comment in `speech.rs` for the authoritative
version):

1. **Phase 1** — acquire the DB lock only to read the attachment row and
   check for an existing edited-transcript conflict, then **drop the
   lock immediately**.
2. **Phase 2** — authorization + the actual native transcription call,
   **with no database lock held at all**.
3. **Phase 3** — re-acquire the lock only for the final write, and
   **re-run the conflict check** (not just reuse Phase 1's now-stale
   result) before writing — because Phase 2 can take minutes, during
   which the transcript could have been edited, deleted, or the
   attachment replaced by the user. Verified by a dedicated test,
   `preflight_reports_conflict_when_the_transcript_was_edited_after_transcription_started`.

`speech_request_authorization` (Swift) was also given a bound (10
minutes) where it previously had none — a user who never responds to
the dialog now gets a typed `NotDetermined` result back rather than the
call hanging forever (this matters independently of the DB-lock fix,
since the calling Rust command's own OS thread would otherwise be tied
up indefinitely either way).

## Secondary Hardening (Defense in Depth, Not Individually Confirmed as *the* Root Cause)

The following changes address real, concrete pitfalls documented for
this exact API/threading shape, applied because they cost little and
close off entire classes of undefined behavior — even though none could
be individually confirmed as the specific cause of the user's report
without a real device reproduction:

- **`autoreleasepool { ... }`** now wraps the full body of both
  `speech_request_authorization` and `speech_transcribe_file_sync`.
  `@_cdecl` functions are invoked from an arbitrary Rust-spawned OS
  thread — not a GCD-managed queue or a Cocoa-registered `NSThread` —
  which is not guaranteed to have an active autorelease pool the way
  every thread in a traditional Cocoa app lifecycle does. Foundation/
  Speech objects created during recognition (`SFTranscription`, bridged
  `NSString`s, the recognizer/request/task themselves) are now drained
  deterministically at the end of each call instead of relying on pool
  behavior this thread was never guaranteed to provide.
- **Double-callback guard.** Both Swift functions' completion handlers
  now take an `NSLock` and check a `delivered`/`guard !delivered else {
  return }` flag before touching shared state or signalling the
  semaphore. `SFSpeechRecognizer`'s `resultHandler` is not documented to
  fire more than once when `shouldReportPartialResults = false`, but the
  previous code had no protection if it ever did (e.g., a final result
  followed by a redundant error callback) — unsynchronized concurrent
  writes to `finalText`/`didFinish` from two threads is a real data race
  by definition, independent of whether it was ever observed.
- **File-existence pre-check.** `speech_transcribe_file_sync` now calls
  `FileManager.default.fileExists(atPath:)` before constructing
  `SFSpeechURLRecognitionRequest`, rather than handing Speech a URL that
  might point to a file deleted or moved between Rust's path resolution
  and the native call.
- **Per-attachment in-flight guard** (`SpeechState`, a new
  Tauri-managed state, mirroring `backup.rs`'s existing
  `BackupState`/`OperationGuard` pattern but scoped per attachment id
  rather than globally). A second `transcribe_audio_attachment` call for
  an attachment already transcribing now returns a typed
  `transcription_already_in_progress` error instead of racing a second
  native call against the first. The frontend already disabled the
  "Transcribe audio" button while `processing` before this session, so
  this is a server-side invariant closing a gap the UI alone couldn't
  guarantee (e.g. rapid duplicate `invoke()` calls, or a future second
  UI surface for the same attachment).
- **Replace/Remove disabled during active transcription**
  (`src/lib/blocks/audioBlock.tsx`) — previously a user could replace or
  remove the audio block while a transcription was mid-flight for it;
  now both actions are disabled (with an explanatory tooltip) while
  `transcription.state === "processing"`.

## What Was NOT Changed, and Why

- **The bridge is still fully synchronous/blocking**, not restructured
  into a streaming/cancellable async design. True mid-flight
  cancellation from the UI (the checklist's "Allow cancellation" for an
  in-progress operation) is **not implemented** — the only cancellation
  path is the existing 300-second internal timeout inside
  `speech_transcribe_file_sync` itself, which now correctly does not
  hold the DB lock while waiting. Restructuring to a cancellable
  streaming bridge is a materially larger architectural change (a new
  callback-based Swift entry point, an async command surface, a
  cancellation token threaded through Rust and the frontend) that was
  judged out of scope for a stabilization slice — attempting it under
  time pressure risked introducing new, less-understood bugs into
  exactly the code path this session's job was to make safer. Flagged
  here explicitly as a known gap, not silently dropped.
- **No out-of-process sandboxing was added.** If the native `Speech`
  framework itself ever raises an uncaught Objective-C exception or
  corrupts memory internally, no amount of Rust-side `catch_unwind` can
  prevent a process-wide crash — that only catches Rust panics, not
  native/ObjC-level faults propagating across the FFI boundary. The
  only way to fully guarantee the *application* survives such a fault
  would be running recognition in a separate child process. This is a
  real, larger architectural option for a future session if a genuine
  in-process native fault is ever confirmed (e.g., via a real crash
  report obtained by a human running the packaged app); it was not
  attempted here because no such report exists to justify it yet, and
  it would be a disproportionate response to a bug (the DB-lock issue)
  that fully explains the reported symptom without needing to be a
  native-level fault at all.

## Test Coverage Added This Session

`src-tauri/src/speech.rs` (`+3` tests, 98 total):

- `in_flight_guard_rejects_a_second_acquire_for_the_same_attachment`
- `in_flight_guard_allows_different_attachments_to_transcribe_concurrently`
- `preflight_reports_conflict_when_the_transcript_was_edited_after_transcription_started`

`src/components/editor/__tests__/AudioBlock.test.tsx` (`+1` test):

- `disables Replace and Remove audio while a transcription is actively processing`

## Honest Summary

**Fixed, with high confidence, via code audit**: a real, concretely
verifiable bug where the shared database mutex was held across a
long/unbounded blocking native call, which plausibly explains an
"app freezes/appears to crash during transcription" symptom matching
the user's report.

**Not confirmed or ruled out**: whether the user's real crash was
*also* (or *instead*) caused by a genuine native-level fault (ObjC
exception, memory corruption) inside the Speech framework itself when
invoked from this specific threading context. The hardening applied
above (autorelease pool, double-callback guard, file-existence
pre-check) closes off the most well-documented classes of such faults
for this exact API shape, but — consistent with this project's
standing instruction to never claim more verification was performed
than actually was — this cannot be stated as *proven* without a real
device reproduction, which remains outstanding for a human with GUI
access to this Mac to perform. If the crash recurs after this fix, the
next step is out-of-process isolation (see "What Was NOT Changed"
above), not further in-process patching.
