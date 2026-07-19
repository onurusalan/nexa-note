import type { TranscriptRepository } from "../../src/repositories/transcriptRepository";
import {
  AttachmentNotFoundError,
  OfflineRecognitionUnavailableError,
  TranscriptionCancelledError,
  TranscriptNotFoundError,
  TranscriptUserEditedConflictError,
} from "../../src/domain/errors";
import type { AuthStatus, SpeechSupport, Transcript } from "../../src/domain/transcript";

/**
 * In-memory `TranscriptRepository` for the Playwright browser fixture — no
 * real native Speech bridge (that's Rust/Swift-only, real-only, covered by
 * `src-tauri/src/speech.rs`'s own test suite), just enough behavior to
 * exercise the "Transcribe audio" UI flow and the review panel
 * deterministically. Configurable per test via the `options` the fixture
 * is constructed with — see `?transcriptionUnsupported=1` etc. in
 * `harnessMain.tsx` for how a spec selects a scenario.
 *
 * `transcribeDelayMs` + `cancelTranscription` simulate the real
 * cancellation flow (`SpeechState`/`speech_cancel_transcription` on the
 * Rust/Swift side) deterministically, without a real native task: a
 * pending transcription can be interrupted by a matching
 * `cancelTranscription` call before its delay elapses.
 */
export function createInMemoryTranscriptRepository(options?: {
  supported?: boolean;
  authStatus?: AuthStatus;
  transcriptText?: string;
  transcribeDelayMs?: number;
}): TranscriptRepository {
  const supported = options?.supported ?? true;
  let authStatus: AuthStatus = options?.authStatus ?? "authorized";
  const transcriptText = options?.transcriptText ?? "This is a simulated on-device transcript.";
  const transcribeDelayMs = options?.transcribeDelayMs ?? 0;
  const transcripts = new Map<string, Transcript>();
  const pendingCancellers = new Map<string, () => void>();
  let counter = 0;

  function now(): string {
    return new Date().toISOString();
  }

  return {
    async checkSpeechSupport(languageCode: string): Promise<SpeechSupport> {
      return { languageCode, supported, authStatus };
    },

    async requestSpeechAuthorization(): Promise<AuthStatus> {
      authStatus = "authorized";
      return authStatus;
    },

    async transcribeAudioAttachment(attachmentId: string, languageCode: string): Promise<Transcript> {
      if (!supported) throw new OfflineRecognitionUnavailableError(languageCode);
      const existing = transcripts.get(attachmentId);
      if (existing?.isUserEdited) throw new TranscriptUserEditedConflictError(attachmentId);

      if (transcribeDelayMs > 0) {
        let timer: ReturnType<typeof setTimeout>;
        try {
          await new Promise<void>((resolve, reject) => {
            timer = setTimeout(resolve, transcribeDelayMs);
            pendingCancellers.set(attachmentId, () => {
              clearTimeout(timer);
              reject(new TranscriptionCancelledError());
            });
          });
        } finally {
          pendingCancellers.delete(attachmentId);
        }
      }

      counter += 1;
      const created = existing?.createdAt ?? now();
      const record: Transcript = {
        id: existing?.id ?? `transcript-${counter}`,
        attachmentId,
        pageId: existing?.pageId ?? "unknown-page",
        languageCode,
        text: transcriptText,
        status: "ready",
        source: "imported_audio",
        engine: "apple_speech_on_device",
        isUserEdited: false,
        createdAt: created,
        updatedAt: now(),
        completedAt: now(),
      };
      transcripts.set(attachmentId, record);
      return record;
    },

    async cancelTranscription(attachmentId: string): Promise<void> {
      pendingCancellers.get(attachmentId)?.();
    },

    async getTranscriptForAttachment(attachmentId: string): Promise<Transcript | null> {
      return transcripts.get(attachmentId) ?? null;
    },

    async updateTranscriptText(transcriptId: string, text: string): Promise<Transcript> {
      const entry = Array.from(transcripts.entries()).find(([, t]) => t.id === transcriptId);
      if (!entry) throw new TranscriptNotFoundError(transcriptId);
      const [attachmentId, record] = entry;
      const updated: Transcript = { ...record, text, isUserEdited: true, updatedAt: now() };
      transcripts.set(attachmentId, updated);
      return updated;
    },

    async deleteTranscript(transcriptId: string): Promise<void> {
      const entry = Array.from(transcripts.entries()).find(([, t]) => t.id === transcriptId);
      if (!entry) throw new AttachmentNotFoundError(transcriptId);
      transcripts.delete(entry[0]);
    },
  };
}
