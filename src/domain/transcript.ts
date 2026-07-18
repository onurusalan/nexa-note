import { z } from "zod";

/** Mirrors `AuthStatus` in `src-tauri/src/speech.rs` (serde `snake_case`). */
export const AUTH_STATUSES = ["not_determined", "denied", "restricted", "authorized"] as const;
export type AuthStatus = (typeof AUTH_STATUSES)[number];
export const authStatusSchema = z.enum(AUTH_STATUSES);

export interface SpeechSupport {
  languageCode: string;
  supported: boolean;
  authStatus: AuthStatus;
}

/** Mirrors `TranscriptDto` in `src-tauri/src/speech.rs`. */
export const TRANSCRIPT_STATUSES = ["pending", "processing", "ready", "cancelled", "failed"] as const;
export type TranscriptStatus = (typeof TRANSCRIPT_STATUSES)[number];

export const TRANSCRIPT_SOURCES = ["recorded_audio", "imported_audio"] as const;
export type TranscriptSource = (typeof TRANSCRIPT_SOURCES)[number];

export interface Transcript {
  id: string;
  attachmentId: string;
  pageId: string;
  languageCode: string;
  text: string;
  status: TranscriptStatus;
  source: TranscriptSource;
  engine: string;
  isUserEdited: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export const transcriptSchema = z.object({
  id: z.string(),
  attachmentId: z.string(),
  pageId: z.string(),
  languageCode: z.string(),
  text: z.string(),
  status: z.enum(TRANSCRIPT_STATUSES),
  source: z.enum(TRANSCRIPT_SOURCES),
  engine: z.string(),
  isUserEdited: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
});

/**
 * Small, curated locale list — see docs/OFFLINE_AUDIO_TRANSCRIPTION.md
 * "Supported Languages". Every entry here still gets a live
 * `checkSpeechSupport` call before being offered as usable; this list
 * only controls what's ever *shown* as an option, never what's trusted
 * as actually on-device-capable.
 */
export const TRANSCRIPTION_LANGUAGE_OPTIONS = [
  { code: "en-US", label: "English (US)" },
  { code: "tr-TR", label: "Türkçe" },
] as const;
export const DEFAULT_TRANSCRIPTION_LANGUAGE = "en-US";
