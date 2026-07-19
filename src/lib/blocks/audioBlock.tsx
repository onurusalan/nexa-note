import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import {
  Captions,
  ExternalLink,
  FolderOpen,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useAttachmentRepository, useTranscriptRepository } from "../../app/RepositoryContext";
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import { importAttachmentFile } from "../attachments/attachmentService";
import { parseAttachmentUri } from "../attachmentUri";
import { logDevError, toUserMessage } from "../errorMessages";
import { useCurrentPageId } from "./pageIdContext";
import { notifyAudioStarted, notifyAudioStopped } from "../audio/audioPlaybackCoordinator";
import { useAudioRecorder } from "../../hooks/useAudioRecorder";
import { useTranscription } from "../../hooks/useTranscription";
import { TranscriptReviewPanel } from "../../components/editor/TranscriptReviewPanel";
import {
  readStoredTranscriptionLanguage,
  writeStoredTranscriptionLanguage,
} from "../transcriptionPreferences";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "../../domain/transcript";

/**
 * A custom local audio block (voice-first session) — same `content:
 * "none"`/stable-URI/no-runtime-state design as `imageBlock.tsx`/
 * `pdfBlock.tsx`/`genericFileBlock.tsx`. Only stable configuration is
 * persisted (`url`, `caption`); playback position, volume, speed, and
 * playing state are session-only React state, never written to
 * `block.props` — see docs/AUDIO_NOTES_ARCHITECTURE.md "Persisted Block
 * Props" for why (an autosave/version entry must never be created merely
 * because the user pressed play).
 */
export const audioBlockSpec = createReactBlockSpec(
  {
    // Named "audioNote", not "audio" — BlockNote ships its own stock
    // `audio` block (`defaultBlockSpecs.audio`, an entirely different
    // component with its own dictionary/actions, e.g. "Rename"/
    // "Download"). Reusing that exact key caused a real, reproducible,
    // flaky bug: BlockNote's own stock block would render instead of
    // this one on some insertions. Mirrors the existing `genericFile`
    // (not `file`) precedent for exactly the same reason — see
    // `genericFileBlock.tsx`'s doc comment.
    type: "audioNote",
    propSchema: {
      url: { default: "" },
      name: { default: "" },
      caption: { default: "" },
    },
    content: "none",
  },
  {
    render: (props) => <AudioBlockView block={props.block} editor={props.editor} />,
  },
);

/**
 * "missing" (the attachment row/physical file can't be found) and
 * "unsupported" (the file exists and loaded, but the browser's own
 * `<audio>` element couldn't decode/play its bytes — a genuinely corrupt
 * or unrecognized-codec file) are deliberately distinct states: they're
 * different real-world situations with the same recovery actions
 * (Replace/Remove), not the same failure reported two different ways.
 */
type LoadState = "idle" | "loading" | "loaded" | "missing" | "unsupported" | "invalid-uri";

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function AudioBlockView({ block, editor }: { block: any; editor: any }) {
  const attachmentRepository = useAttachmentRepository();
  const transcriptRepository = useTranscriptRepository();
  const pageId = useCurrentPageId();
  const [state, setState] = useState<LoadState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  const [originalName, setOriginalName] = useState<string>("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [transcriptionOpen, setTranscriptionOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const requestIdRef = useRef(0);

  const url: string = block.props.url ?? "";
  const attachmentId = parseAttachmentUri(url);

  const transcription = useTranscription(
    state === "loaded" ? attachmentId : null,
    readStoredTranscriptionLanguage(),
    transcriptRepository,
  );

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (!url) {
      setState("idle");
      return;
    }
    if (!attachmentId) {
      setState("invalid-uri");
      return;
    }

    setState("loading");
    attachmentRepository
      .getAttachmentById(attachmentId)
      .then((attachment) => resolveAttachmentDisplayUrl(attachment.relativePath).then((resolved) => ({ attachment, resolved })))
      .then(({ attachment, resolved }) => {
        if (requestIdRef.current !== requestId) return;
        setDisplayUrl(resolved);
        setOriginalName(attachment.originalName);
        if (attachment.durationMs !== null) setDuration(attachment.durationMs / 1000);
        setState("loaded");
      })
      .catch((err: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logDevError("audioBlock.resolve", err);
        setState("missing");
      });
    // Reset session-only playback state on every URL change (including Replace).
    setIsPlaying(false);
    setCurrentTime(0);
  }, [url, attachmentId, attachmentRepository]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    return () => notifyAudioStopped(el);
  }, []);

  function updateProps(patch: Record<string, unknown>) {
    editor.updateBlock(block.id, { props: { ...block.props, ...patch } });
  }

  async function handleFileSelected(file: File) {
    setBusy(true);
    setError(null);
    try {
      const { uri } = await importAttachmentFile(file, pageId, attachmentRepository);
      updateProps({ url: uri, name: file.name });
      setRecorderOpen(false);
    } catch (err) {
      logDevError("audioBlock.import", err);
      setError(toUserMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** A saved recording is a `Blob`, not a `File` — wrapped here so it goes through the exact same `importAttachmentFile` pipeline (and the exact same Rust-side re-validation) as an imported file, never a separate "trust the recorder" path. */
  async function handleRecordingSaved(blob: Blob, mimeType: string) {
    const ext = mimeType.includes("mp4")
      ? "m4a"
      : mimeType.includes("wav")
        ? "wav"
        : mimeType.includes("webm")
          ? "webm"
          : "ogg";
    const file = new File([blob], `recording.${ext}`, { type: mimeType });
    await handleFileSelected(file);
  }

  function handleRemove() {
    editor.removeBlocks([block.id]);
  }

  async function handleRevealInFinder() {
    if (!attachmentId) return;
    try {
      await invoke("reveal_attachment_in_finder", { attachmentId });
    } catch (err) {
      logDevError("audioBlock.reveal", err);
      setError(toUserMessage(err));
    }
  }

  async function handleOpenExternal() {
    if (!attachmentId) return;
    try {
      await invoke("open_attachment_external", { attachmentId });
    } catch (err) {
      logDevError("audioBlock.openExternal", err);
      setError(toUserMessage(err));
    }
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
    } else {
      el.pause();
    }
  }

  function skip(deltaSeconds: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || duration, el.currentTime + deltaSeconds));
  }

  function handleSeek(nextSeconds: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = nextSeconds;
    setCurrentTime(nextSeconds);
  }

  function handleSpeedChange(nextSpeed: number) {
    const el = audioRef.current;
    setSpeed(nextSpeed);
    if (el) el.playbackRate = nextSpeed;
  }

  function toggleMute() {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  }

  function handleLanguageChange(code: string) {
    transcription.setLanguageCode(code);
    writeStoredTranscriptionLanguage(code);
  }

  /** Never auto-inserted — see TranscriptReviewPanel's doc comment. Both insert paths go through BlockNote's own `insertBlocks`, never raw DOM manipulation. */
  function handleInsertBelow(text: string) {
    editor.insertBlocks(
      [{ type: "paragraph", content: text }],
      block.id,
      "after",
    );
  }

  function handleInsertAtCursor(text: string) {
    const cursor = editor.getTextCursorPosition();
    editor.insertBlocks([{ type: "paragraph", content: text }], cursor.block, "after");
  }

  async function handleSaveEdit(text: string) {
    setBusy(true);
    try {
      await transcription.saveEdit(text);
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscardTranscript() {
    setBusy(true);
    try {
      await transcription.discard();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full" contentEditable={false} data-content-type="audioNote">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mp4,audio/wav,.m4a,.wav"
        style={{ display: "none" }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFileSelected(file);
        }}
      />

      {state === "idle" && recorderOpen && (
        <AudioRecorderPanel
          busy={busy}
          onSaved={handleRecordingSaved}
          onCancel={() => setRecorderOpen(false)}
        />
      )}

      {state === "idle" && !recorderOpen && (
        <div className="flex w-full gap-2">
          <button
            type="button"
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3.5 text-sm text-muted-foreground hover:bg-muted disabled:cursor-default disabled:opacity-70"
            onClick={() => setRecorderOpen(true)}
            disabled={busy}
          >
            <Mic size={18} aria-hidden="true" />
            <span>Record audio note</span>
          </button>
          <button
            type="button"
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3.5 text-sm text-muted-foreground hover:bg-muted disabled:cursor-default disabled:opacity-70"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="nn-spin" size={18} aria-hidden="true" />
            ) : (
              <FolderOpen size={18} aria-hidden="true" />
            )}
            <span>{busy ? "Importing…" : "Import audio file"}</span>
          </button>
        </div>
      )}

      {state === "loading" && (
        <div
          className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3.5 text-sm text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          <span>Loading audio…</span>
        </div>
      )}

      {(state === "missing" || state === "invalid-uri" || state === "unsupported") && (
        <div
          className="flex items-center gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-3"
          role="alert"
        >
          <Mic size={20} aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
            <strong>{state === "unsupported" ? "This audio could not be played" : "Audio unavailable"}</strong>
            {block.props.name ? (
              <span className="truncate text-xs text-muted-foreground">{block.props.name}</span>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              <RefreshCw size={14} aria-hidden="true" /> Replace
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted"
              onClick={handleRemove}
            >
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          </div>
        </div>
      )}

      {state === "loaded" && displayUrl && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3">
          <audio
            ref={audioRef}
            src={displayUrl}
            preload="metadata"
            onPlay={(event) => {
              setIsPlaying(true);
              notifyAudioStarted(event.currentTarget);
            }}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            onLoadedMetadata={(event) => {
              if (Number.isFinite(event.currentTarget.duration)) {
                setDuration(event.currentTarget.duration);
              }
            }}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onError={() => setState("unsupported")}
          />

          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={isPlaying ? "Pause" : "Play"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground hover:bg-accent/90"
              onClick={togglePlay}
            >
              {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </button>

            <button
              type="button"
              aria-label="Back 10 seconds"
              title="Back 10 seconds"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => skip(-10)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Forward 10 seconds"
              title="Forward 10 seconds"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => skip(10)}
            >
              <RotateCw size={16} aria-hidden="true" />
            </button>

            <label className="flex flex-1 items-center gap-2 text-xs tabular-nums text-muted-foreground">
              <span>{formatTime(currentTime)}</span>
              <input
                type="range"
                aria-label="Seek"
                className="h-1 flex-1 accent-accent"
                min={0}
                max={duration || 0}
                step={0.1}
                value={Math.min(currentTime, duration || 0)}
                onChange={(event) => handleSeek(Number(event.target.value))}
              />
              <span>{formatTime(duration)}</span>
            </label>

            <button
              type="button"
              aria-label={muted ? "Unmute" : "Mute"}
              className="text-muted-foreground hover:text-foreground"
              onClick={toggleMute}
            >
              {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
            </button>

            <label className="sr-only" htmlFor={`audio-speed-${block.id}`}>
              Playback speed
            </label>
            <select
              id={`audio-speed-${block.id}`}
              className="rounded border border-border bg-background px-1.5 py-0.5 text-xs text-foreground"
              value={speed}
              onChange={(event) => handleSpeedChange(Number(event.target.value))}
            >
              {PLAYBACK_SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              className="min-w-0 flex-1 border-none bg-transparent text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/70"
              aria-label="Audio caption"
              placeholder={originalName || "Add a caption…"}
              defaultValue={block.props.caption ?? ""}
              onBlur={(event) => {
                if (event.target.value !== block.props.caption) {
                  updateProps({ caption: event.target.value });
                }
              }}
            />
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                aria-label="Open externally"
                title="Open externally"
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={handleOpenExternal}
              >
                <ExternalLink size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Reveal in Finder"
                title="Reveal in Finder"
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={handleRevealInFinder}
              >
                <FolderOpen size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Toggle transcription panel"
                title="Transcribe audio"
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setTranscriptionOpen((open) => !open)}
                disabled={transcription.state === "checking_support"}
              >
                <Captions size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Replace audio"
                title={
                  transcription.state === "processing"
                    ? "Replace is disabled while transcription is running"
                    : "Replace audio"
                }
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy || transcription.state === "processing"}
              >
                <RefreshCw size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Remove audio block"
                title={
                  transcription.state === "processing"
                    ? "Remove is disabled while transcription is running"
                    : "Remove"
                }
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
                onClick={handleRemove}
                disabled={transcription.state === "processing"}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {transcriptionOpen && (
            <TranscriptionPanel
              transcription={transcription}
              busy={busy}
              onLanguageChange={handleLanguageChange}
              onSaveEdit={handleSaveEdit}
              onInsertBelow={handleInsertBelow}
              onInsertAtCursor={handleInsertAtCursor}
              onDiscard={() => void handleDiscardTranscript()}
            />
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="mt-1.5 text-xs text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

/**
 * Renders the current step of the transcription state machine
 * (`useTranscription`) — a language picker plus whatever action is valid
 * from that state. Kept as a small dispatcher over `TranscriptReviewPanel`
 * (the only part with a text-editing surface) rather than folding
 * everything into one component, since most states here have no text to
 * show at all.
 */
function TranscriptionPanel({
  transcription,
  busy,
  onLanguageChange,
  onSaveEdit,
  onInsertBelow,
  onInsertAtCursor,
  onDiscard,
}: {
  transcription: ReturnType<typeof useTranscription>;
  busy: boolean;
  onLanguageChange: (code: string) => void;
  onSaveEdit: (text: string) => Promise<void>;
  onInsertBelow: (text: string) => void;
  onInsertAtCursor: (text: string) => void;
  onDiscard: () => void;
}) {
  const languageSelect = (
    <select
      className="rounded border border-border bg-background px-1.5 py-0.5 text-xs text-foreground"
      aria-label="Transcription language"
      value={transcription.languageCode}
      onChange={(event) => onLanguageChange(event.target.value)}
      disabled={transcription.state === "processing"}
    >
      {TRANSCRIPTION_LANGUAGE_OPTIONS.map((option) => (
        <option key={option.code} value={option.code}>
          {option.label}
        </option>
      ))}
    </select>
  );

  if (transcription.state === "checking_support") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground" role="status" aria-live="polite">
        <Loader2 className="nn-spin" size={14} aria-hidden="true" />
        Checking on-device speech support…
      </div>
    );
  }

  if (transcription.state === "unsupported") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
        <span>On-device speech recognition isn't available for this language on this Mac.</span>
        {languageSelect}
      </div>
    );
  }

  if (transcription.state === "permission_denied") {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
        Speech recognition permission was not granted. Allow it for NexaNote in System Settings →
        Privacy &amp; Security → Speech Recognition, then try again.
      </div>
    );
  }

  if (transcription.state === "failed") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
        <span>{transcription.errorMessage ?? "Transcription failed."}</span>
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-destructive/10"
          onClick={() => void transcription.transcribe()}
        >
          Try again
        </button>
      </div>
    );
  }

  if (transcription.state === "conflict") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs">
        <span>This transcript has edits that would be lost by retranscribing.</span>
        <div className="flex gap-1.5">
          <button
            type="button"
            className="rounded px-2 py-1 text-muted-foreground hover:bg-muted"
            onClick={transcription.keepExisting}
          >
            Keep edited version
          </button>
          <button
            type="button"
            className="rounded bg-accent px-2 py-1 font-medium text-accent-foreground hover:bg-accent/90"
            onClick={() => void transcription.confirmReplace()}
          >
            Replace
          </button>
        </div>
      </div>
    );
  }

  if (transcription.state === "processing") {
    return (
      <div
        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        <span className="flex items-center gap-2">
          <Loader2 className="nn-spin" size={14} aria-hidden="true" />
          Transcribing on-device… this can take a while for longer recordings.
        </span>
        <button
          type="button"
          className="shrink-0 rounded px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => void transcription.cancel()}
        >
          Cancel
        </button>
      </div>
    );
  }

  if (transcription.state === "completed" && transcription.transcript) {
    return (
      <TranscriptReviewPanel
        transcript={transcription.transcript}
        busy={busy}
        onSaveEdit={onSaveEdit}
        onInsertBelow={onInsertBelow}
        onInsertAtCursor={onInsertAtCursor}
        onRetranscribe={() => void transcription.transcribe()}
        onDiscard={onDiscard}
      />
    );
  }

  // "ready" and "permission_needed" both show the same call-to-action —
  // `transcribe()` internally requests authorization first when needed.
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-3">
      {languageSelect}
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/90"
        onClick={() => void transcription.transcribe()}
      >
        <Captions size={13} aria-hidden="true" />
        Transcribe audio
      </button>
    </div>
  );
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Embedded inline in the audio block's idle state (see `AudioBlockView`
 * above) rather than a separate modal/dialog — recording is short-lived
 * and page context (which page you're recording into) should stay
 * visible the whole time. Drives `useAudioRecorder` end to end: request
 * permission → recording (with a live elapsed timer and a hard stop at
 * the maximum duration) → preview (play back before committing) → Save
 * (imports through the same pipeline as a file import) or Discard.
 */
function AudioRecorderPanel({
  busy,
  onSaved,
  onCancel,
}: {
  busy: boolean;
  onSaved: (blob: Blob, mimeType: string) => Promise<void>;
  onCancel: () => void;
}) {
  const recorder = useAudioRecorder();

  return (
    <div
      className="flex w-full flex-col gap-2.5 rounded-lg border border-border bg-muted/20 px-4 py-3.5"
      role="group"
      aria-label="Record audio note"
    >
      {recorder.state === "idle" && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Ready to record.</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/90"
              onClick={() => void recorder.start()}
            >
              Start recording
            </button>
            <button
              type="button"
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {recorder.state === "requesting_permission" && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite">
          <Loader2 className="nn-spin" size={16} aria-hidden="true" />
          Requesting microphone access…
        </div>
      )}

      {(recorder.state === "recording" || recorder.state === "stopping") && (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm" role="status" aria-live="polite">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-destructive"
              style={{ animation: "nn-spin 1.4s ease-in-out infinite alternate" }}
              aria-hidden="true"
            />
            <span>Recording… {formatElapsed(recorder.elapsedMs)}</span>
          </div>
          <button
            type="button"
            className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/90 disabled:opacity-60"
            onClick={recorder.stop}
            disabled={recorder.state === "stopping"}
          >
            Stop
          </button>
        </div>
      )}

      {recorder.state === "preview" && recorder.previewUrl && (
        <div className="flex flex-col gap-2">
          <audio src={recorder.previewUrl} controls className="w-full" />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              onClick={recorder.cancel}
              disabled={busy}
            >
              Discard
            </button>
            <button
              type="button"
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              onClick={recorder.reset}
              disabled={busy}
            >
              Record again
            </button>
            <button
              type="button"
              className="flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/90 disabled:opacity-60"
              disabled={busy || !recorder.previewBlob}
              onClick={() => {
                if (recorder.previewBlob) {
                  void onSaved(recorder.previewBlob, recorder.previewBlob.type);
                }
              }}
            >
              {busy && <Loader2 className="nn-spin" size={14} aria-hidden="true" />}
              Save to page
            </button>
          </div>
        </div>
      )}

      {(recorder.state === "permission_denied" ||
        recorder.state === "unavailable" ||
        recorder.state === "failed") && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-sm text-destructive">
            {recorder.errorMessage}
          </p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              onClick={recorder.reset}
            >
              Try again
            </button>
            <button
              type="button"
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              onClick={onCancel}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
