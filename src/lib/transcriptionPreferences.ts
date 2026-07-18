import { DEFAULT_TRANSCRIPTION_LANGUAGE, TRANSCRIPTION_LANGUAGE_OPTIONS } from "../domain/transcript";

/**
 * Last-selected transcription language — a local, device-only UI
 * preference (never page content, never SQLite, never synced), following
 * the same "single dedicated localStorage key" precedent as
 * `src/lib/theme.ts` rather than folding into the versioned
 * `workspacePreferences.ts` schema, since this is a single scalar with no
 * migration story of its own.
 */
const STORAGE_KEY = "nexanote.transcription-language.v1";

const VALID_CODES: ReadonlySet<string> = new Set(TRANSCRIPTION_LANGUAGE_OPTIONS.map((o) => o.code));

export function readStoredTranscriptionLanguage(): string {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw !== null && VALID_CODES.has(raw) ? raw : DEFAULT_TRANSCRIPTION_LANGUAGE;
  } catch {
    return DEFAULT_TRANSCRIPTION_LANGUAGE;
  }
}

export function writeStoredTranscriptionLanguage(languageCode: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, languageCode);
  } catch {
    // Best-effort only — the in-memory selection still applies for this session.
  }
}
