import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptRepository } from "../repositories/transcriptRepository";
import { AppError } from "../domain/errors";
import type { Transcript } from "../domain/transcript";
import { logDevError, toUserMessage } from "../lib/errorMessages";

/**
 * Distinct from audio playback state (`isPlaying`/`currentTime` in
 * `audioBlock.tsx`) — transcription is a separate, longer-running
 * operation with its own failure modes. See
 * docs/OFFLINE_AUDIO_TRANSCRIPTION.md "Transcription State Machine".
 *
 * - `checking_support`: pre-flight `checkSpeechSupport` call, before any
 *   button is shown as enabled.
 * - `unsupported`: no on-device recognizer exists for the selected
 *   language on this Mac. Never falls back to network recognition —
 *   there is no state that does.
 * - `permission_needed` / `permission_denied`: distinct because the
 *   former can still prompt (`requestSpeechAuthorization`); the latter
 *   can only be resolved in System Settings.
 * - `conflict`: an existing transcript has user edits that transcribing
 *   again would discard — the caller must explicitly confirm replacement
 *   (see `confirmReplace`) before anything is overwritten.
 */
export type TranscriptionState =
  | "checking_support"
  | "unsupported"
  | "permission_needed"
  | "permission_denied"
  | "ready"
  | "processing"
  | "completed"
  | "conflict"
  | "failed";

export interface UseTranscriptionResult {
  state: TranscriptionState;
  transcript: Transcript | null;
  errorMessage: string | null;
  languageCode: string;
  setLanguageCode: (code: string) => void;
  /** Begins (or re-runs) transcription for the current language. */
  transcribe: () => Promise<void>;
  /** Only valid while `processing` — asks the native task to stop; returns to `ready` on success, never writes a transcript. */
  cancel: () => Promise<void>;
  /** Only valid from `conflict` — discards the existing edited transcript and retranscribes. */
  confirmReplace: () => Promise<void>;
  /** Only valid from `conflict` — keeps the existing edited transcript, returns to `completed`. */
  keepExisting: () => void;
  saveEdit: (text: string) => Promise<void>;
  discard: () => Promise<void>;
}

/**
 * Owns the transcription state machine for one audio attachment. Loads
 * any existing transcript on mount, then drives `checkSpeechSupport` →
 * `transcribeAudioAttachment` on demand. Every transition is guarded by a
 * monotonic request id so a stale async result (e.g. the language
 * changed mid-request) can never clobber a newer one — same pattern as
 * `useAudioRecorder`'s `sessionIdRef`.
 */
export function useTranscription(
  attachmentId: string | null,
  languageCodeInitial: string,
  transcriptRepository: TranscriptRepository,
): UseTranscriptionResult {
  const [state, setState] = useState<TranscriptionState>("checking_support");
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [languageCode, setLanguageCode] = useState(languageCodeInitial);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!attachmentId) return;
    const requestId = ++requestIdRef.current;
    setState("checking_support");
    setErrorMessage(null);

    (async () => {
      const existing = await transcriptRepository.getTranscriptForAttachment(attachmentId);
      if (requestIdRef.current !== requestId) return;
      setTranscript(existing);

      const support = await transcriptRepository.checkSpeechSupport(languageCode);
      if (requestIdRef.current !== requestId) return;

      if (!support.supported) {
        setState("unsupported");
        return;
      }
      if (existing) {
        setState("completed");
        return;
      }
      if (support.authStatus === "authorized") {
        setState("ready");
      } else if (support.authStatus === "not_determined") {
        setState("permission_needed");
      } else {
        setState("permission_denied");
      }
    })().catch((err: unknown) => {
      if (requestIdRef.current !== requestId) return;
      logDevError("useTranscription.init", err);
      setErrorMessage(toUserMessage(err));
      setState("failed");
    });
  }, [attachmentId, languageCode, transcriptRepository]);

  const runTranscription = useCallback(async () => {
    if (!attachmentId) return;
    const requestId = ++requestIdRef.current;
    setState("processing");
    setErrorMessage(null);
    try {
      const result = await transcriptRepository.transcribeAudioAttachment(attachmentId, languageCode);
      if (requestIdRef.current !== requestId) return;
      setTranscript(result);
      setState("completed");
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      if (err instanceof AppError && err.code === "TRANSCRIPT_USER_EDITED_CONFLICT") {
        setState("conflict");
        return;
      }
      if (err instanceof AppError && err.code === "TRANSCRIPTION_CANCELLED") {
        // User-initiated cancellation, not a failure — nothing was
        // written, the audio and any prior transcript are untouched.
        setState("ready");
        return;
      }
      logDevError("useTranscription.transcribe", err);
      setErrorMessage(toUserMessage(err));
      setState("failed");
    }
  }, [attachmentId, languageCode, transcriptRepository]);

  const cancel = useCallback(async () => {
    if (!attachmentId || state !== "processing") return;
    try {
      await transcriptRepository.cancelTranscription(attachmentId);
    } catch (err) {
      // Best-effort — the operation may have already finished, or the
      // command itself failed; either way, the UI shouldn't get stuck
      // in `processing` forever waiting for a cancel that won't land.
      logDevError("useTranscription.cancel", err);
    }
  }, [attachmentId, state, transcriptRepository]);

  const transcribe = useCallback(async () => {
    if (state === "permission_needed") {
      const requestId = ++requestIdRef.current;
      try {
        const status = await transcriptRepository.requestSpeechAuthorization();
        if (requestIdRef.current !== requestId) return;
        if (status !== "authorized") {
          setState("permission_denied");
          return;
        }
      } catch (err) {
        if (requestIdRef.current !== requestId) return;
        logDevError("useTranscription.requestAuth", err);
        setErrorMessage(toUserMessage(err));
        setState("failed");
        return;
      }
    }
    await runTranscription();
  }, [state, runTranscription, transcriptRepository]);

  const confirmReplace = useCallback(async () => {
    if (!transcript) return;
    const requestId = ++requestIdRef.current;
    try {
      await transcriptRepository.deleteTranscript(transcript.id);
      if (requestIdRef.current !== requestId) return;
      setTranscript(null);
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      logDevError("useTranscription.confirmReplace", err);
      setErrorMessage(toUserMessage(err));
      setState("failed");
      return;
    }
    await runTranscription();
  }, [transcript, runTranscription, transcriptRepository]);

  const keepExisting = useCallback(() => {
    setState("completed");
  }, []);

  const saveEdit = useCallback(
    async (text: string) => {
      if (!transcript) return;
      try {
        const updated = await transcriptRepository.updateTranscriptText(transcript.id, text);
        setTranscript(updated);
      } catch (err) {
        logDevError("useTranscription.saveEdit", err);
        setErrorMessage(toUserMessage(err));
        setState("failed");
      }
    },
    [transcript, transcriptRepository],
  );

  const discard = useCallback(async () => {
    if (!transcript) return;
    try {
      await transcriptRepository.deleteTranscript(transcript.id);
      setTranscript(null);
      setState("ready");
    } catch (err) {
      logDevError("useTranscription.discard", err);
      setErrorMessage(toUserMessage(err));
      setState("failed");
    }
  }, [transcript, transcriptRepository]);

  return {
    state,
    transcript,
    errorMessage,
    languageCode,
    setLanguageCode,
    transcribe,
    cancel,
    confirmReplace,
    keepExisting,
    saveEdit,
    discard,
  };
}
