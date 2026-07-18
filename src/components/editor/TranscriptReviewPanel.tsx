import { useState } from "react";
import { Check, Copy, Loader2, RefreshCw, Trash2, TextCursorInput, ArrowDownToLine } from "lucide-react";
import type { Transcript } from "../../domain/transcript";

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

/**
 * Editable review surface for a completed transcript — never
 * auto-inserted into the page (see docs/OFFLINE_AUDIO_TRANSCRIPTION.md
 * "Never Auto-Insert"). Every placement of the text into the document is
 * an explicit user action (Insert below / Insert at cursor); the
 * transcript otherwise only lives in `audio_transcripts` until the user
 * chooses to do something with it.
 */
export function TranscriptReviewPanel({
  transcript,
  busy,
  onSaveEdit,
  onInsertBelow,
  onInsertAtCursor,
  onRetranscribe,
  onDiscard,
}: {
  transcript: Transcript;
  busy: boolean;
  onSaveEdit: (text: string) => Promise<void>;
  onInsertBelow: (text: string) => void;
  onInsertAtCursor: (text: string) => void;
  onRetranscribe: () => void;
  onDiscard: () => void;
}) {
  const [text, setText] = useState(transcript.text);
  const [copied, setCopied] = useState(false);
  const dirty = text !== transcript.text;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access denied — no user-facing error needed for a non-critical convenience action.
    }
  }

  return (
    <div
      className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/20 px-4 py-3.5"
      role="group"
      aria-label="Transcript review"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
          {transcript.isUserEdited ? "Edited" : "Machine-generated"}
        </span>
        <span>{transcript.languageCode}</span>
        <span aria-hidden="true">·</span>
        <span>{formatTimestamp(transcript.createdAt)}</span>
      </div>

      <label className="sr-only" htmlFor={`transcript-text-${transcript.id}`}>
        Transcript text
      </label>
      <textarea
        id={`transcript-text-${transcript.id}`}
        className="min-h-[6rem] w-full resize-y rounded border border-border bg-background px-2.5 py-2 text-sm text-foreground outline-none focus:border-accent"
        value={text}
        onChange={(event) => setText(event.target.value)}
        disabled={busy}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-accent-foreground bg-accent hover:bg-accent/90 disabled:cursor-default disabled:opacity-60"
          onClick={() => void onSaveEdit(text)}
          disabled={busy || !dirty}
        >
          {busy ? <Loader2 className="nn-spin" size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
          Save
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted disabled:cursor-default disabled:opacity-60"
          onClick={() => onInsertBelow(text)}
          disabled={busy}
        >
          <ArrowDownToLine size={13} aria-hidden="true" /> Insert below
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted disabled:cursor-default disabled:opacity-60"
          onClick={() => onInsertAtCursor(text)}
          disabled={busy}
        >
          <TextCursorInput size={13} aria-hidden="true" /> Insert at cursor
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted disabled:cursor-default disabled:opacity-60"
          onClick={() => void handleCopy()}
          disabled={busy}
        >
          <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-muted disabled:cursor-default disabled:opacity-60"
          onClick={onRetranscribe}
          disabled={busy}
        >
          <RefreshCw size={13} aria-hidden="true" /> Retranscribe
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-destructive hover:bg-destructive/10 disabled:cursor-default disabled:opacity-60"
          onClick={onDiscard}
          disabled={busy}
        >
          <Trash2 size={13} aria-hidden="true" /> Discard
        </button>
      </div>
    </div>
  );
}
