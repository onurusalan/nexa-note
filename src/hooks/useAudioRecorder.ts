import { useCallback, useEffect, useRef, useState } from "react";
import {
  MAX_RECORDING_DURATION_MS,
  pickSupportedMimeType,
  type RecorderState,
} from "../lib/audio/audioRecorder";
import { pauseActiveAudio } from "../lib/audio/audioPlaybackCoordinator";
import { logDevError } from "../lib/errorMessages";

export interface UseAudioRecorderResult {
  state: RecorderState;
  elapsedMs: number;
  /** Safe, user-facing message only — never a raw browser/native error. */
  errorMessage: string | null;
  previewUrl: string | null;
  previewBlob: Blob | null;
  start: () => Promise<void>;
  stop: () => void;
  cancel: () => void;
  /** Returns to `idle` from `preview`/`failed`/`permission_denied`/`unavailable` — e.g. "Record again". */
  reset: () => void;
}

/**
 * Local-only audio recording via the standard `getUserMedia`/
 * `MediaRecorder` Web APIs — no native Swift/AVFoundation bridge (see
 * docs/AUDIO_NOTES_ARCHITECTURE.md "Native Bridge Decision" for why that
 * was investigated and deferred). Pause/resume is intentionally not
 * offered — see the architecture doc's "Known Limitations".
 *
 * State transitions are guarded by a monotonic `sessionId` so a stale
 * async callback (e.g. a permission prompt resolving after the user
 * already cancelled) can never resurrect a cancelled/replaced session.
 */
export function useAudioRecorder(): UseAudioRecorderResult {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);

  const sessionIdRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    if (state !== "recording") return;
    setState("stopping");
    clearTimer();
    recorderRef.current?.stop();
  }, [state, clearTimer]);

  const cancel = useCallback(() => {
    const mySession = ++sessionIdRef.current; // invalidates any in-flight permission/onstop callback
    void mySession;
    clearTimer();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.onstop = null; // don't produce a preview for a cancelled recording
      recorderRef.current.stop();
    }
    stopTracks();
    recorderRef.current = null;
    chunksRef.current = [];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewBlob(null);
    setElapsedMs(0);
    setState("idle");
  }, [clearTimer, stopTracks, previewUrl]);

  const reset = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewBlob(null);
    setElapsedMs(0);
    setErrorMessage(null);
    setState("idle");
  }, [previewUrl]);

  const start = useCallback(async () => {
    if (state !== "idle" && state !== "failed" && state !== "permission_denied") return;
    const mySession = ++sessionIdRef.current;
    setErrorMessage(null);
    setState("requesting_permission");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (sessionIdRef.current !== mySession) return; // stale — a newer session/cancel already happened
      logDevError("useAudioRecorder.getUserMedia", err);
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setState("permission_denied");
        setErrorMessage("Microphone access was denied. Allow it in System Settings to record.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setState("unavailable");
        setErrorMessage("No microphone is available on this Mac.");
      } else {
        setState("failed");
        setErrorMessage("Could not start recording.");
      }
      return;
    }
    if (sessionIdRef.current !== mySession) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    const mimeType = pickSupportedMimeType();
    if (!mimeType) {
      stream.getTracks().forEach((track) => track.stop());
      setState("unavailable");
      setErrorMessage("Audio recording is not supported on this Mac.");
      return;
    }

    pauseActiveAudio();
    streamRef.current = stream;
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      if (sessionIdRef.current !== mySession) return;
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      stopTracks();
      const url = URL.createObjectURL(blob);
      setPreviewBlob(blob);
      setPreviewUrl(url);
      setState("preview");
    };
    recorder.onerror = (event) => {
      if (sessionIdRef.current !== mySession) return;
      logDevError("useAudioRecorder.mediaRecorder", event);
      clearTimer();
      stopTracks();
      setState("failed");
      setErrorMessage("Recording failed unexpectedly.");
    };

    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    recorder.start();
    setElapsedMs(0);
    setState("recording");

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      setElapsedMs(elapsed);
      if (elapsed >= MAX_RECORDING_DURATION_MS) {
        clearTimer();
        setState("stopping");
        recorder.stop();
      }
    }, 250);
  }, [state, clearTimer, stopTracks]);

  useEffect(
    () => () => {
      // Unmount safety net: never leave a live mic/recorder session behind.
      clearTimer();
      recorderRef.current?.stop();
      stopTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    // Intentional unmount-only cleanup — deps deliberately empty, not a reactive effect.
    [],
  );

  return { state, elapsedMs, errorMessage, previewUrl, previewBlob, start, stop, cancel, reset };
}
