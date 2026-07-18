/**
 * Framework-free core for local audio recording: picks the best
 * `MediaRecorder` mime type this WKWebView actually supports (never
 * assumed — always checked live via `MediaRecorder.isTypeSupported`),
 * and defines the recorder's state machine. See
 * docs/AUDIO_NOTES_ARCHITECTURE.md "Recording Architecture".
 */

export type RecorderState =
  | "idle"
  | "requesting_permission"
  | "recording"
  | "stopping"
  | "preview"
  | "saving"
  | "saved"
  | "discarding"
  | "failed"
  | "permission_denied"
  | "unavailable";

/**
 * Preference order: `audio/mp4` (AAC — WebKit's native, efficient,
 * broadly-compatible format, and what `store_audio` in
 * `src-tauri/src/attachments.rs` most readily recognizes as `.m4a`) before
 * `audio/webm`/`audio/ogg` (Chromium/Firefox-oriented — kept as a
 * best-effort fallback only; `store_audio` cannot recognize either as an
 * accepted format, so a browser that only supports these would fail at
 * save time with a clear "unsupported audio type" error rather than
 * silently producing an unusable file). Pause/resume is deliberately not
 * implemented — see "Known Limitations" in the architecture doc.
 */
const MIME_TYPE_PREFERENCE = ["audio/mp4", "audio/webm", "audio/ogg"] as const;

export function pickSupportedMimeType(
  isTypeSupported: (type: string) => boolean = (type) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type),
): string | null {
  for (const candidate of MIME_TYPE_PREFERENCE) {
    if (isTypeSupported(candidate)) return candidate;
  }
  return null;
}

/** Four hours — see docs/AUDIO_NOTES_ARCHITECTURE.md "Recording and Import Limits". Mirrors `MAX_RECORDING_DURATION_MS` in `src/domain/attachment.ts`. */
export const MAX_RECORDING_DURATION_MS = 4 * 60 * 60 * 1000;

export function isRecorderStateTerminal(state: RecorderState): boolean {
  return state === "saved" || state === "failed" || state === "unavailable";
}
