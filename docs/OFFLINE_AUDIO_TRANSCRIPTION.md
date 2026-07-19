# NexaNote Offline Audio Transcription

Transcribes an existing audio note attachment to text, entirely
on-device, via the native bridge described in
`docs/NATIVE_SPEECH_BRIDGE.md`. Never uploads audio or text anywhere;
never falls back to network recognition.

## Offline-Only Guarantee

`request.requiresOnDeviceRecognition = true` is set unconditionally in
`native/SpeechBridge.swift`'s `speech_transcribe_file_sync` — there is
no code path anywhere in the Swift bridge, the Rust layer, or the
frontend that can flip this or fall back to a network recognizer. If
no on-device recognizer exists for a language on this Mac,
`transcribe_audio_attachment` returns `offline_recognition_unavailable`
and the UI shows that message — it never silently tries a cloud
service instead.

## Data Model

Uses the `audio_transcripts` table, created (empty, unused) by a prior
session's migration `0006_audio_attachments` specifically so this
feature wouldn't need a new migration — its existing schema (`id`,
`attachment_id` UNIQUE, `page_id`, `language_code`, `text`, `status`,
`source`, `engine`, `is_user_edited`, `created_at`, `updated_at`,
`completed_at`) already matched this session's requirements exactly.
No migration was added this session.

## Transcription State Machine

`src/hooks/useTranscription.ts`, deliberately separate from audio
*playback* state (`isPlaying`/`currentTime` in `audioBlock.tsx`) —
transcription is a longer-running operation with its own failure
modes:

`checking_support` → `unsupported` | `permission_needed` |
`permission_denied` | `ready` → `processing` → `completed` | `conflict`
| `failed`, with `processing` also able to return to `ready` via a
user-initiated **Cancel** (see "Cancellation" below).

- **`unsupported`**: no on-device recognizer for the selected language
  on this Mac (never a network fallback).
- **`permission_needed`** vs **`permission_denied`**: the former can
  still prompt (`requestSpeechAuthorization`); the latter can only be
  resolved in System Settings.
- **`conflict`**: an existing transcript has user edits
  (`is_user_edited`) that transcribing again would discard. The Rust
  command refuses to overwrite it (`transcript_user_edited_conflict`);
  the UI surfaces an explicit Replace/Keep choice
  (`confirmReplace`/`keepExisting`) rather than ever silently
  overwriting edited text.

Every async transition is guarded by a monotonic request id (the same
pattern as `useAudioRecorder`'s `sessionIdRef`), so a stale result
(e.g. the language changed mid-request) can never clobber a newer one.

## Cancellation

A **Cancel** button is shown next to the "Transcribing on-device…"
message while `processing`. Clicking it calls
`cancelTranscription(attachmentId)`, which reaches
`speech_cancel_transcription` on the Rust/Swift side — a real native
task cancellation (`SFSpeechRecognitionTask.cancel()`), not a UI-only
abandon-and-hope. The in-flight `transcribe_audio_attachment` call then
resolves with a `transcription_cancelled` error, which
`useTranscription` maps back to the `ready` state (not `failed`) —
nothing is written to `audio_transcripts`, and any previously completed
transcript for the attachment is untouched. See
`docs/TRANSCRIPTION_CRASH_ANALYSIS.md` "Addendum" for the full native
implementation.

## Transcription Entry Point

A "Transcribe audio" action (`Captions` icon, `aria-label="Toggle
transcription panel"`) on the existing audio block
(`src/lib/blocks/audioBlock.tsx`), visible once the block is in its
`loaded` state. Opens an inline panel showing, per state: a checking
spinner, an unsupported message with a language picker, a permission
message, a processing spinner, a Replace/Keep conflict prompt, or (once
completed) the review panel.

## Language Support

Initial curated list (`src/domain/transcript.ts`,
`TRANSCRIPTION_LANGUAGE_OPTIONS`): system default English (`en-US`) and
Turkish (`tr-TR`). Every entry still requires a live
`check_speech_support` call before being usable — the list only
controls what's ever *shown*, never what's trusted as actually
on-device-capable. The last-selected language persists locally
(`src/lib/transcriptionPreferences.ts`, a dedicated
`localStorage` key — not page content, never synced, not folded into
the versioned `workspacePreferences.ts` schema since it's a single
scalar with no migration story of its own).

## Transcript Review Panel

`src/components/editor/TranscriptReviewPanel.tsx` — editable, never
auto-inserted into the page. Actions:

- **Save** — persists edits via `update_transcript_text`, which marks
  `is_user_edited = 1` (protecting the text from a future silent
  overwrite).
- **Insert below** — inserts a new paragraph block after the audio
  block via BlockNote's own `editor.insertBlocks(..., block.id,
  "after")`.
- **Insert at cursor** — inserts after whatever block
  `editor.getTextCursorPosition()` currently reports.
- **Copy** — clipboard only, best-effort (a denied clipboard permission
  is not treated as an error worth surfacing for this convenience
  action).
- **Retranscribe** — re-runs `transcribe()`; automatically surfaces the
  conflict prompt if the existing transcript was edited.
- **Discard** — deletes the `audio_transcripts` row and returns to the
  `ready` state.

## Stability Fix (Later Session)

A later session found and fixed a real bug where the shared database
mutex was held across the entire transcription call (permission dialog
wait + up to 300s of recognition), freezing every other DB-touching
command in the app for that window — see
`docs/TRANSCRIPTION_CRASH_ANALYSIS.md` for the full root-cause writeup,
the fix (a three-phase lock scope + per-attachment in-flight guard), and
what remains unconfirmed without a real device reproduction.

## Known Gaps / Deferred Scope

- **Search-readiness / plain-text extraction**: not wired in this
  session. `extractPlainText` (`src/lib/pageContentCodec.ts`) operates
  only on the block tree and has no access to the separately-stored
  `audio_transcripts` table; making transcripts searchable would need
  an architecture change (either duplicating transcript text into the
  block tree via "Insert below"/"Insert at cursor", which already works
  today, or extending the extraction/search path to also query
  `audio_transcripts`) beyond this session's scope. Documented here as
  a known gap rather than forced.
- **Create-child-page from transcript**: not implemented — deferred for
  the same time-budget reason; "Insert below"/"Insert at cursor" cover
  the primary need (getting the text into the page).
- **Long-audio duration limit**: the native bridge's blocking call has
  a 300-second timeout (see `docs/NATIVE_SPEECH_BRIDGE.md`), after
  which it cancels the task and returns `transcription_failed`. No
  separate pre-flight duration check was added on top of that — the
  existing `AUDIO_TOO_LARGE`/attachment size limits already bound how
  large an importable file can be.
- **Live dictation**: not implemented — a distinct, separate feature
  (streaming partial results, cursor anchoring, spoken punctuation).
  Nothing in this codebase exposes a "Dictate text" action.

## Backup Integration

No code change was required or expected: `src-tauri/src/backup.rs`
already snapshots the whole SQLite database (including
`audio_transcripts`, populated or not) via the same kind-agnostic
`PRAGMA` online-backup path every other table uses. Confirmed by
`backup::tests::backup_includes_and_verifies_audio_attachments_alongside_other_kinds`
continuing to pass unmodified.

## Testing

- **Rust** (`src-tauri/src/speech.rs`, 19 tests): auth-status decoding
  (every known code + fail-closed on unknown), on-device support checks
  (supported / unsupported / no recognizer for locale at all) via
  `FakeSpeechEngine`, DB-only pure-logic tests against a plain
  in-memory `rusqlite::Connection` for `preflight_and_check_conflict`
  (not-found / not-audio / edited-conflict / allowed-retranscription /
  re-checked-mid-flight-edit), `check_authorization` (unsupported
  locale / prompts-and-succeeds / denied), `upsert_transcript`
  (insert-then-update-in-place, never duplicates a row), the
  per-attachment `InFlightGuard` (rejects a second concurrent
  transcription / allows different attachments concurrently), and
  `cancel_transcription_with` (marks the entry cancelled and calls
  `engine.cancel()` with the right operation id / a harmless no-op when
  nothing is in flight).
- **Vitest**: `src/repositories/__tests__/transcriptRepository.test.ts`
  (13 tests — every Rust error code maps to its typed `AppError`
  subclass), `src/components/editor/__tests__/AudioBlock.test.tsx`
  (5 tests — full transcribe → review → insert-below flow,
  unsupported-language message, Replace/Keep conflict prompt,
  Replace/Remove disabled while processing, Cancel returns to ready).
- **Playwright** (`e2e/audioTranscription.spec.ts`, WebKit, 5 tests):
  the real native bridge is never used —
  `e2e/fixtures/inMemoryTranscriptRepository.ts` is a fully
  deterministic fake (configurable supported/unsupported via
  `?transcriptionUnsupported=1`, and an artificial delay via
  `?transcribeDelayMs=`), exercising the real `useTranscription` state
  machine and the real review-panel/insert/cancel UI. Covers:
  transcribe → review → Insert below actually adds text to the page,
  editing a transcript marks it "Edited", no external network requests
  occur, the unsupported-language message appears with no "Transcribe
  audio" button offered, and cancelling an in-progress transcription
  returns to `ready` with no transcript written.
- **What's not covered by automated tests**: real on-device recognition
  against real captured audio — see
  `docs/NATIVE_SPEECH_BRIDGE.md` "What Was and Wasn't Verified".
