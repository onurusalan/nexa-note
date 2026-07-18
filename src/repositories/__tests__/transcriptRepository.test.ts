import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranscriptRepository } from "../transcriptRepository";
import {
  AttachmentNotAudioError,
  AttachmentNotFoundError,
  OfflineRecognitionUnavailableError,
  SpeechPermissionDeniedError,
  TranscriptionFailedError,
  TranscriptNotFoundError,
  TranscriptUserEditedConflictError,
} from "../../domain/errors";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

function transcriptRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    attachmentId: "22222222-2222-4222-8222-222222222222",
    pageId: "33333333-3333-4333-8333-333333333333",
    languageCode: "en-US",
    text: "hello world",
    status: "ready",
    source: "imported_audio",
    engine: "apple_speech_on_device",
    isUserEdited: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("transcriptRepository", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("parses speech support from check_speech_support", async () => {
    invokeMock.mockResolvedValueOnce({
      languageCode: "en-US",
      supported: true,
      authStatus: "authorized",
    });
    const repo = createTranscriptRepository();
    const support = await repo.checkSpeechSupport("en-US");
    expect(support.supported).toBe(true);
    expect(support.authStatus).toBe("authorized");
    expect(invokeMock).toHaveBeenCalledWith("check_speech_support", { languageCode: "en-US" });
  });

  it("parses the auth status from request_speech_authorization", async () => {
    invokeMock.mockResolvedValueOnce("denied");
    const repo = createTranscriptRepository();
    await expect(repo.requestSpeechAuthorization()).resolves.toBe("denied");
  });

  it("parses a transcript returned by transcribe_audio_attachment", async () => {
    invokeMock.mockResolvedValueOnce(transcriptRow());
    const repo = createTranscriptRepository();
    const transcript = await repo.transcribeAudioAttachment("attachment-1", "en-US");
    expect(transcript.text).toBe("hello world");
    expect(invokeMock).toHaveBeenCalledWith("transcribe_audio_attachment", {
      attachmentId: "attachment-1",
      languageCode: "en-US",
    });
  });

  it("returns null when no transcript exists for the attachment", async () => {
    invokeMock.mockResolvedValueOnce(null);
    const repo = createTranscriptRepository();
    await expect(repo.getTranscriptForAttachment("attachment-1")).resolves.toBeNull();
  });

  it("maps attachment_not_found to AttachmentNotFoundError", async () => {
    invokeMock.mockRejectedValueOnce("attachment_not_found");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "en-US")).rejects.toBeInstanceOf(
      AttachmentNotFoundError,
    );
  });

  it("maps attachment_not_audio to AttachmentNotAudioError", async () => {
    invokeMock.mockRejectedValueOnce("attachment_not_audio");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "en-US")).rejects.toBeInstanceOf(
      AttachmentNotAudioError,
    );
  });

  it("maps transcript_user_edited_conflict to TranscriptUserEditedConflictError", async () => {
    invokeMock.mockRejectedValueOnce("transcript_user_edited_conflict");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "en-US")).rejects.toBeInstanceOf(
      TranscriptUserEditedConflictError,
    );
  });

  it("maps offline_recognition_unavailable to OfflineRecognitionUnavailableError", async () => {
    invokeMock.mockRejectedValueOnce("offline_recognition_unavailable");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "xx-XX")).rejects.toBeInstanceOf(
      OfflineRecognitionUnavailableError,
    );
  });

  it("maps speech_permission_denied to SpeechPermissionDeniedError", async () => {
    invokeMock.mockRejectedValueOnce("speech_permission_denied");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "en-US")).rejects.toBeInstanceOf(
      SpeechPermissionDeniedError,
    );
  });

  it("maps transcription_failed to TranscriptionFailedError", async () => {
    invokeMock.mockRejectedValueOnce("transcription_failed");
    const repo = createTranscriptRepository();
    await expect(repo.transcribeAudioAttachment("a1", "en-US")).rejects.toBeInstanceOf(
      TranscriptionFailedError,
    );
  });

  it("maps transcript_not_found to TranscriptNotFoundError", async () => {
    invokeMock.mockRejectedValueOnce("transcript_not_found");
    const repo = createTranscriptRepository();
    await expect(repo.updateTranscriptText("t1", "edited")).rejects.toBeInstanceOf(
      TranscriptNotFoundError,
    );
  });

  it("invokes update_transcript_text with the given id and text", async () => {
    invokeMock.mockResolvedValueOnce(transcriptRow({ text: "edited", isUserEdited: true }));
    const repo = createTranscriptRepository();
    const updated = await repo.updateTranscriptText("t1", "edited");
    expect(updated.isUserEdited).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("update_transcript_text", {
      transcriptId: "t1",
      text: "edited",
    });
  });

  it("invokes delete_transcript with the given id", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const repo = createTranscriptRepository();
    await repo.deleteTranscript("t1");
    expect(invokeMock).toHaveBeenCalledWith("delete_transcript", { transcriptId: "t1" });
  });
});
