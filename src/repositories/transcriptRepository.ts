import { invoke } from "@tauri-apps/api/core";
import {
  AppError,
  AttachmentNotAudioError,
  AttachmentNotFoundError,
  DatabaseError,
  OfflineRecognitionUnavailableError,
  SpeechPermissionDeniedError,
  TranscriptionAlreadyInProgressError,
  TranscriptionCancelledError,
  TranscriptionFailedError,
  TranscriptNotFoundError,
  TranscriptUserEditedConflictError,
} from "../domain/errors";
import {
  authStatusSchema,
  transcriptSchema,
  type AuthStatus,
  type SpeechSupport,
  type Transcript,
} from "../domain/transcript";
import { z } from "zod";

const speechSupportDtoSchema = z.object({
  languageCode: z.string(),
  supported: z.boolean(),
  authStatus: authStatusSchema,
});

/**
 * All operations are typed Rust commands (`src-tauri/src/speech.rs`) —
 * there is no `SqlDriver`-backed fallback, since on-device recognition is
 * fundamentally native-bridge work only Rust/Swift can perform. Tests
 * inject a fake implementation instead of this production factory.
 */
export interface TranscriptRepository {
  checkSpeechSupport(languageCode: string): Promise<SpeechSupport>;
  requestSpeechAuthorization(): Promise<AuthStatus>;
  transcribeAudioAttachment(attachmentId: string, languageCode: string): Promise<Transcript>;
  /** Best-effort: a no-op if nothing is in progress for this attachment. */
  cancelTranscription(attachmentId: string): Promise<void>;
  getTranscriptForAttachment(attachmentId: string): Promise<Transcript | null>;
  updateTranscriptText(transcriptId: string, text: string): Promise<Transcript>;
  deleteTranscript(transcriptId: string): Promise<void>;
}

function parseSpeechSupport(dto: unknown): SpeechSupport {
  const result = speechSupportDtoSchema.safeParse(dto);
  if (!result.success) {
    throw new DatabaseError("Malformed speech support response returned by the speech command", {
      cause: result.error,
    });
  }
  return result.data;
}

function parseAuthStatus(dto: unknown): AuthStatus {
  const result = authStatusSchema.safeParse(dto);
  if (!result.success) {
    throw new DatabaseError("Malformed auth status returned by the speech command", {
      cause: result.error,
    });
  }
  return result.data;
}

function parseTranscript(dto: unknown): Transcript {
  const result = transcriptSchema.safeParse(dto);
  if (!result.success) {
    throw new DatabaseError("Malformed transcript returned by the speech command", {
      cause: result.error,
    });
  }
  return result.data;
}

function mapTranscriptError(code: unknown, attachmentOrTranscriptId?: string): never {
  switch (code) {
    case "attachment_not_found":
      throw new AttachmentNotFoundError(attachmentOrTranscriptId ?? "unknown");
    case "attachment_not_audio":
      throw new AttachmentNotAudioError(attachmentOrTranscriptId ?? "unknown");
    case "transcript_user_edited_conflict":
      throw new TranscriptUserEditedConflictError(attachmentOrTranscriptId ?? "unknown");
    case "offline_recognition_unavailable":
      throw new OfflineRecognitionUnavailableError(attachmentOrTranscriptId ?? "unknown");
    case "speech_permission_denied":
      throw new SpeechPermissionDeniedError();
    case "transcription_failed":
      throw new TranscriptionFailedError("on-device recognition did not produce a result");
    case "transcript_not_found":
      throw new TranscriptNotFoundError(attachmentOrTranscriptId ?? "unknown");
    case "transcription_already_in_progress":
      throw new TranscriptionAlreadyInProgressError(attachmentOrTranscriptId ?? "unknown");
    case "transcription_cancelled":
      throw new TranscriptionCancelledError();
    default:
      throw new DatabaseError(typeof code === "string" ? code : "Unexpected speech error", {
        cause: code,
      });
  }
}

async function withErrorWrapping<T>(fn: () => Promise<T>, id?: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    mapTranscriptError(error, id);
  }
}

/** Production implementation — invokes the Rust commands directly. */
export function createTranscriptRepository(): TranscriptRepository {
  return {
    checkSpeechSupport: (languageCode) =>
      withErrorWrapping(async () =>
        parseSpeechSupport(await invoke<unknown>("check_speech_support", { languageCode })),
      ),
    requestSpeechAuthorization: () =>
      withErrorWrapping(async () =>
        parseAuthStatus(await invoke<unknown>("request_speech_authorization")),
      ),
    transcribeAudioAttachment: (attachmentId, languageCode) =>
      withErrorWrapping(
        async () =>
          parseTranscript(
            await invoke<unknown>("transcribe_audio_attachment", { attachmentId, languageCode }),
          ),
        attachmentId,
      ),
    cancelTranscription: (attachmentId) =>
      withErrorWrapping(async () => {
        await invoke("cancel_transcription", { attachmentId });
      }, attachmentId),
    getTranscriptForAttachment: (attachmentId) =>
      withErrorWrapping(async () => {
        const dto = await invoke<unknown>("get_transcript_for_attachment", { attachmentId });
        return dto === null ? null : parseTranscript(dto);
      }, attachmentId),
    updateTranscriptText: (transcriptId, text) =>
      withErrorWrapping(
        async () =>
          parseTranscript(await invoke<unknown>("update_transcript_text", { transcriptId, text })),
        transcriptId,
      ),
    deleteTranscript: (transcriptId) =>
      withErrorWrapping(async () => {
        await invoke("delete_transcript", { transcriptId });
      }, transcriptId),
  };
}
