# NexaNote Audio Notes Architecture

Local audio recording, import, and playback — no native Speech/
AVFoundation bridge, no network, no upload, ever. See
"Transcription and Dictation Status" at the end of this document for
why offline transcription/live dictation (Phases E/F of the originating
brief) were investigated and explicitly not implemented this session.

## Native Bridge Decision

Investigated in order of the originating brief's own preference:

1. **A narrow native Tauri plugin/Swift bridge for recording** — not
   used. The standard Web `getUserMedia`/`MediaRecorder` APIs, already
   available in WKWebView on macOS, cover recording and playback
   completely without any native code, matching this project's existing
   "no shell, no arbitrary process, no unreviewed binary" posture with
   zero additional attack surface. Building and maintaining a Swift
   bridge purely for *recording* (as opposed to on-device *speech
   recognition*, which genuinely has no Web API equivalent — see below)
   would have added real complexity for no capability gain.
2. **A Swift/AVFoundation+Speech bridge for on-device transcription and
   live dictation** — investigated, not implemented. This is a real,
   separate need (no Web Speech API can be used per the offline-only
   requirement — see below) requiring actual Xcode-based native
   development, entitlements, and device/permission-dialog testing that
   cannot be responsibly verified in this environment. See
   "Transcription and Dictation Status."

## Offline-Only Guarantee

NexaNote never uses: OpenAI/Whisper/Google/Azure/AWS transcription
APIs, browser `SpeechRecognition` (which on most platforms silently
depends on a remote service), any cloud fallback, or audio/transcript
upload of any kind. Recording and playback use only local Web APIs
against local `MediaStream`/`Blob` data; imported/recorded bytes are
validated and stored exclusively through the existing local attachment
pipeline (`src-tauri/src/attachments.rs`) — the same one images/PDFs/
generic files already use, with zero network capability granted to it.

## Microphone Permission

`src-tauri/Info.plist` (a new file — Tauri's macOS bundler merges any
file literally named `Info.plist` next to `tauri.conf.json`) adds
`NSMicrophoneUsageDescription`. No `NSSpeechRecognitionUsageDescription`
is added: that permission has no user-facing purpose yet, since
transcription/dictation aren't implemented — adding it would let macOS
prompt for a permission tied to a feature that doesn't exist, which is
misleading. The permission prompt itself is entirely OS/WKWebView-driven
by the first real `getUserMedia({ audio: true })` call — nothing in
NexaNote requests it at startup or requests it merely to enable
playback.

## Data Model

### Attachments (migration `0006_audio_attachments`)

Generalizes `attachments` again — the same SQLite table-rebuild pattern
migration `0004` used to add `pdf`/`generic_file` — to add
`kind = 'audio'` and four nullable, audio-only metadata columns:
`duration_ms`, `audio_codec`, `sample_rate_hz`, `channel_count`. A
`CHECK` constraint mirrors the existing image-only `width`/`height`
invariant: these four columns must be `NULL` for every non-audio row.

**Populated honestly, not approximated.** For WAV (a container simple
enough to parse exactly with no dependency — see `parse_wav_metadata` in
`src-tauri/src/attachments.rs`), `sample_rate_hz`/`channel_count` come
straight from the `fmt ` chunk, and `duration_ms` is computed exactly
from the `data` chunk's byte size and the header's own byte rate. For
M4A (macOS's own native recording format), all four are left `NULL`:
the actual parameters live inside nested MPEG-4 boxes (`moov`/`trak`/
`mdia`/`mdhd`) that would need a real container parser to read
correctly, and guessing was rejected as worse than admitting the gap
(matches the existing PDF `page_count` precedent in migration 0004's
own doc comment — a value intentionally left for a future phase rather
than faked).

### Transcripts (`audio_transcripts`, additive in the same migration)

Created now, **deliberately empty** — no code writes to it this session
(see "Transcription and Dictation Status"). Adding the table now, rather
than in a future migration, means a later phase implementing
transcription needs no schema change for the storage shape itself, only
the Rust/frontend code that populates it. `attachment_id` is `UNIQUE`
(at most one current transcript per audio attachment — a simple
replace-in-place policy, not a full revision system, matching the
brief's own "avoid building another full version system unless needed"
guidance) and cascades on attachment deletion.

## Supported Audio Formats

| Format | Signature check | Accepted | Metadata |
|---|---|---|---|
| WAV (PCM) | `RIFF....WAVE` | yes | exact (sample rate, channels, duration) |
| M4A/MP4 (AAC) | `....ftyp` box at byte 4 | yes | none (container not parsed) |
| MP3 | frame sync / ID3 | **no** | — |

MP3 is deliberately excluded. Unlike WAV (trivial exact header parse)
and M4A (macOS's own native format, a simple box-signature check),
correctly validating an MP3 frame stream needs a real frame-sync
parser, and this session had no way to verify decode/playback
correctness in a *packaged* macOS build — the conservative choice per
the "only enable formats actually validated" guidance. `audio/mpeg` is
not in the mime allow-list (`src/domain/attachment.ts`) or the
migration's `CHECK` constraint.

Real content is always sniffed (`store_audio` in `attachments.rs`) —
never the claimed extension or a browser-reported MIME type, matching
every other attachment kind in this codebase.

## Recording Format Choice

`src/lib/audio/audioRecorder.ts`'s `pickSupportedMimeType` tries, in
order: `audio/mp4` (AAC — WebKit's native, efficient format), then
`audio/webm`, then `audio/ogg` as best-effort fallbacks for engines
that don't support `audio/mp4` (`MediaRecorder.isTypeSupported` is
always checked live, never assumed). If a WKWebView build only supports
`audio/webm`/`audio/ogg`, recording still produces a file, but
`store_audio` will reject it at save time with a clear "unsupported
audio type" error (neither container is in the accepted-formats table
above) rather than silently producing an unusable attachment — this is
an honest, surfaced limitation, not a silent failure.

## Recording and Import Limits

- Maximum recording duration: 4 hours (`MAX_RECORDING_DURATION_MS`) —
  the recorder stops itself cleanly and transitions to preview, it does
  not crash or corrupt the in-progress recording.
- Maximum audio file size (recorded or imported): 500 MB
  (`MAX_AUDIO_SIZE_BYTES`, enforced in `src-tauri/src/attachments.rs`,
  mirrored as a client-side pre-check in
  `src/lib/attachments/attachmentService.ts`).

## Physical Storage

Reuses the existing hash-sharded, deduplicated attachment tree
unchanged in shape:

```
attachments/audio/<sha256[0:2]>/<sha256[2:4]>/<sha256>.<wav|m4a>
```

Same guarantees as every other kind: staged-then-atomically-finalized
write, SHA-256 deduplication (identical bytes reuse the existing file),
no original filename or page title in the physical path, no absolute
path ever persisted, stable `nexanote://attachment/<uuid>` reference
resolved fresh on every access via `resolveAttachmentDisplayUrl`
(never cached across restarts). `tauri.conf.json`'s asset-protocol
scope and CSP were extended (`$APPDATA/attachments/audio/**`, and a new
`media-src` CSP directive — the original CSP had no `media-src` at all,
so it would have fallen back to `default-src 'self'`, which does not
include the `asset:`/`http://asset.localhost` origins `<audio>`
playback needs).

## Recorder State Machine

`src/lib/audio/audioRecorder.ts` (types) + `src/hooks/useAudioRecorder.ts`
(the stateful hook):

```
idle → requesting_permission → recording → stopping → preview → (saved | idle via cancel/reset)
                             ↘ permission_denied
                             ↘ unavailable (no supported mime type / no device)
                             ↘ failed
```

- **Pause/resume is intentionally not implemented.** Reliable
  pause/resume needs the native recorder to guarantee a single valid
  continuous output container across pause boundaries; `MediaRecorder`
  does support `.pause()`/`.resume()`, but verifying the resulting file
  is never corrupt across real WKWebView builds was out of this
  session's verifiable scope. Exposing a "Pause" button that might
  produce an unplayable recording would be worse than not having one —
  the recorder offers Stop only, matching the brief's own explicit
  fallback ("offer Stop and Continue as a new recording... do not
  expose a broken Pause button").
- **Interrupted-recording recovery** (the brief's C.6 requirement — a
  staged-but-unfinished native recording surviving an app crash) does
  not apply the same way to this Web-API-based design: `MediaRecorder`
  buffers chunks in browser memory (`chunksRef`) until `.stop()`, so a
  renderer crash loses in-progress audio regardless of any staging
  directory NexaNote might maintain — there is no on-disk partial file
  to recover mid-recording. This is an inherent property of the chosen
  (lower-risk, no-native-bridge) architecture, documented honestly
  rather than built around with a staging mechanism that couldn't
  actually protect against the failure mode it's meant for.
- **Stale-session protection**: every `start()` call increments a
  `sessionIdRef`; any async callback (a permission prompt resolving
  late, a stale `MediaRecorder.onstop`) checks its captured session id
  before touching state, so a cancelled/superseded session can never
  resurrect itself.
- **One-active-audio policy**: `src/lib/audio/audioPlaybackCoordinator.ts`
  is a small module-level singleton (not React context, since audio
  blocks mount/unmount independently) — starting a new recording calls
  `pauseActiveAudio()`, and any `<audio>` element starting playback
  pauses whatever else was playing via `notifyAudioStarted`.

## Audio Block

`src/lib/blocks/audioBlock.tsx`, registered in `nexaNoteBlockSchema` as
**`audioNote`** — deliberately **not** `"audio"`. BlockNote ships its
own stock `audio` block (`defaultBlockSpecs.audio`) with its own
dictionary/actions (`file_rename`, `file_download`, etc.); reusing that
exact schema key caused a real, reproducible, initially-flaky bug where
BlockNote's own stock block rendered instead of this one on some
insertions. Renaming to `audioNote` mirrors the existing `genericFile`
(not `file`) precedent in this codebase for exactly the same collision-
avoidance reason (see `genericFileBlock.tsx`'s own doc comment).

Only `url`/`name`/`caption` are persisted block props — never playback
position, volume, speed, or playing state, all of which are ordinary
React state local to the block's render. This matters concretely: **no
autosave, no page version, and no recovery-draft write is ever
triggered by pressing play, seeking, or changing speed** — verified by
a dedicated test (`workspacePreferencesWiring`-style pattern applied to
audio: `BlockNoteEditor` tests already prove preference changes don't
touch save state; the audio block's playback state simply never enters
`block.props` in the first place, so there's nothing for autosave to
even observe).

Player: play/pause, seek (range input — keyboard-accessible by
construction, doubling as the "non-visual waveform alternative" the
brief calls for), skip ±10s, mute, speed (0.5×–2×), caption, open
externally, reveal in Finder, replace, remove. **No waveform** — a
professional progress/seek bar is used instead, per the brief's own
explicit fallback ("if waveform generation is not reliable, use a
professional progress bar rather than a fake waveform"); generating a
real bounded peak array would need decoding the full audio client-side,
which was judged disproportionate to this slice.

### Missing vs. Unsupported — a real bug found and fixed

Two distinct failure states exist, not one conflated "Audio
unavailable":

- **`missing`**: the attachment metadata row or physical file can't be
  found (`getAttachmentById` rejects).
- **`unsupported`**: the file was found and its metadata resolved
  successfully, but the browser's own `<audio>` element failed to
  decode/play the actual bytes (a genuinely corrupt or unrecognized-
  codec file) — the `<audio onError>` handler.

These used to be the same state. Building the Playwright suite for this
block surfaced a real, reproducible flaky failure: a test fixture using
a *fake, non-decodable* stub blob (a bare 12-byte `ftyp` box — enough to
pass `store_audio`'s signature check, but not real audio) would
sometimes have its `<audio>` element's real async decode/error probe
fire *after* the attachment had already resolved successfully,
flipping the block's state from `loaded` back to `missing` — a genuine
race between two independent async operations racing to set the same
piece of state. The fix was two-layered: (1) give "the file couldn't be
decoded" its own distinct `unsupported` state and message, and (2) fix
the test fixture to use genuinely valid, decodable minimal WAV bytes
(trivial to construct correctly) instead of a signature-only stub, so
the success path is actually deterministic. Both are real, permanent
fixes — not a workaround to make a flaky test pass. See
`e2e/audioBlock.spec.ts`'s top-of-file comment for the full account.

## Plain-Text Extraction and Search Readiness

`extractPlainText` in `src/lib/pageContentCodec.ts` produces, for an
audio block with no transcript: `[Audio: <caption or original
filename>]` — never the attachment UUID, hash, relative path, or
runtime asset URL. When transcription ships in a future phase, an
*approved* transcript's text is appended as a second line, exactly
mirroring the PDF/generic-file caption pattern already in place; the
extraction function already has a comment marking exactly where that
line will go. No FTS5 index exists yet in this codebase (a separate,
larger phase) — this extraction function is what a future search
index will read from, so audio is already "search-ready" in the same
sense every other block type is.

## Backup Integration

**No backup code changes were needed.** `create_backup_inner` and
`verify_archive` in `src-tauri/src/backup.rs` were already written
kind-agnostically: `SELECT relative_path FROM attachments` (no `WHERE
kind = ...` filter) and a generic `attachments/` path-prefix check mean
every attachment kind, including the new `audio` kind, was already
included in backup creation and covered by verification the moment the
migration shipped. `backup_includes_and_verifies_audio_attachments_alongside_other_kinds`
(a new Rust test) proves this directly rather than just asserting it.

## Version History, Recovery, and Trash

Also required no code changes, for the same structural reason: page
versions and recovery drafts store the block tree (including an audio
block's `url`/`caption` props) exactly as BlockNote produces it — no
audio bytes are ever copied into a version row, and restoring an old
version or a recovery draft just re-renders whatever block tree it
contains, resolving the audio block the same way a live page does
(showing the `missing` state if the referenced attachment no longer
exists). Trash/restore doesn't touch attachment rows at all, so audio
remains playable after a page is restored, identical to images/PDFs.

## Testing Notes

- **Rust**: `src-tauri/src/attachments.rs` — 12 new tests covering valid
  WAV (exact duration/metadata), valid stereo WAV, valid M4A (null
  metadata), a RIFF-but-not-WAVE rejection, a truncated `fmt ` chunk
  rejection, oversized-file rejection, deduplication, distinct paths,
  and hash-sharded/no-filename-leak path shape.
  `src-tauri/src/backup.rs` — 1 new test (see above).
- **Vitest**: `src/lib/audio/__tests__/{audioRecorder,
  audioPlaybackCoordinator}.test.ts` (mime-type preference/fallback,
  one-active-audio coordination), `src/db/__tests__/migration0006.test.ts`
  (9 tests — fresh apply, idempotence, row preservation, both new
  `CHECK` constraints, unrecognized-kind rejection, transcript
  cascade), `src/repositories/__tests__/attachmentRepository.test.ts`
  (audio + M4A-null-metadata rows), `src/components/editor/__tests__/AudioBlock.test.tsx`
  (6 tests — loaded/missing/unsupported/idle states, caption edit,
  opening the recorder panel without touching the microphone before
  Start is pressed).
- **Playwright** (`e2e/audioBlock.spec.ts`, WebKit): the real microphone
  is never used — `getUserMedia`/`MediaRecorder` are replaced with a
  deterministic fake installed via `page.addInitScript` (run before the
  app's own scripts), exercising `useAudioRecorder`'s real state
  machine and its real interaction surface with the `MediaRecorder` API
  shape (`start`/`stop`/`ondataavailable`/`onstop`/`onerror`), not a
  mocked-out hook. Covers: slash-menu insertion, full record → preview →
  save → playable-block flow, discard-never-inserts, permission-denied
  message, and no external network requests (`blob:`/`data:` URLs are
  same-process memory reads, correctly excluded from that check,
  matching the existing convention in `imageAttachments.spec.ts`).
- **Manual verification performed this session**: screenshots captured
  via the same Playwright/WebKit harness at each recorder stage (idle →
  ready → recording with live timer → preview with native browser
  transport controls → saved block with the full custom player:
  play/skip/seek/mute/speed/caption/actions) — reviewed directly, not
  merely asserted by a test. **Not performed**: driving the real,
  packaged Tauri app with a physical microphone and real System
  Settings permission dialogs — that requires an actual macOS GUI
  interaction this environment cannot perform, and is not claimed here.
  See `docs/SESSION_HANDOFF.md` for the exact manual-verification
  checklist still outstanding for a human to run.

## Transcription and Dictation Status

**Updated in a later session.** Offline audio *transcription* is now
implemented — see `docs/NATIVE_SPEECH_BRIDGE.md` (the native Swift↔Rust
bridge and its feasibility verification) and
`docs/OFFLINE_AUDIO_TRANSCRIPTION.md` (the transcription feature itself:
state machine, review panel, testing). The paragraphs below are kept
for history — they describe why transcription was deferred in the
session that first built recording/playback, and the feasibility
questions they raised were the ones the later session's Phase A gate
actually answered (Xcode Command Line Tools alone proved sufficient;
no full Xcode was needed).

**Live dictation is still not implemented** — a distinct, separate
feature (streaming partial results, cursor anchoring, spoken
punctuation) from one-shot file transcription. Nothing in this codebase
exposes a "Dictate text" action.

---

*Original deferral note, from the session that built recording/playback
only:*

**Why**: on-device transcription/live dictation has no Web API
equivalent under NexaNote's offline-only requirement (`SpeechRecognition`
depends on a remote service on most platforms and cannot be trusted to
stay on-device). The only viable path is a native bridge to Apple's
`Speech`/`AVFoundation` frameworks (`SFSpeechRecognizer` with
`requiresOnDeviceRecognition = true`), which requires:

- Actual Xcode-based Swift/Objective-C development, compiled and linked
  into the Tauri binary via a build step this repository doesn't have
  yet.
- Real entitlements and a second Info.plist key
  (`NSSpeechRecognitionUsageDescription`).
- Verification against real on-device recognizer availability per
  locale, real permission-dialog flows, and real audio-buffer streaming
  to `SFSpeechAudioBufferRecognitionRequest` — none of which can be
  responsibly built or verified without a real device/Xcode round-trip
  this environment cannot perform.

Attempting to fabricate this bridge without genuine verification would
risk exactly the "claims a manual check was performed when it wasn't"
failure mode this project's own instructions explicitly warn against.
