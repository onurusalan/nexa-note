import type { TranscriptRepository } from "../repositories/transcriptRepository";

/** Mirrors `createStubBackupRepository` (see `stubBackupRepository.ts`) for {@link TranscriptRepository}. */
export function createStubTranscriptRepository(
  overrides: Partial<TranscriptRepository> = {},
): TranscriptRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub transcript repository: ${name} was called without an override`);
    };

  return {
    checkSpeechSupport: overrides.checkSpeechSupport ?? notImplemented("checkSpeechSupport"),
    requestSpeechAuthorization:
      overrides.requestSpeechAuthorization ?? notImplemented("requestSpeechAuthorization"),
    transcribeAudioAttachment:
      overrides.transcribeAudioAttachment ?? notImplemented("transcribeAudioAttachment"),
    cancelTranscription: overrides.cancelTranscription ?? notImplemented("cancelTranscription"),
    getTranscriptForAttachment:
      overrides.getTranscriptForAttachment ?? notImplemented("getTranscriptForAttachment"),
    updateTranscriptText: overrides.updateTranscriptText ?? notImplemented("updateTranscriptText"),
    deleteTranscript: overrides.deleteTranscript ?? notImplemented("deleteTranscript"),
  };
}
