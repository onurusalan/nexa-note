import { useEffect } from "react";
import { X } from "lucide-react";
import { useFeedbackStore, type FeedbackMessage } from "../../state/feedbackStore";

const SUCCESS_AUTO_DISMISS_MS = 4000;

/**
 * Fixed-position toast stack, rendered once at the app shell level so it
 * survives route changes. Success messages auto-dismiss; errors stay until
 * manually dismissed (they need to "remain long enough to be understood").
 * Each message is its own live region (`status`/`alert`) so rapid
 * successive actions announce distinctly rather than overwriting one
 * shared region.
 */
export function FeedbackRegion() {
  const messages = useFeedbackStore((s) => s.messages);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
      {messages.map((message) => (
        <FeedbackItem key={message.id} message={message} />
      ))}
    </div>
  );
}

function FeedbackItem({ message }: { message: FeedbackMessage }) {
  const dismissFeedback = useFeedbackStore((s) => s.dismissFeedback);

  useEffect(() => {
    if (message.kind !== "success") return;
    const timer = setTimeout(() => dismissFeedback(message.id), SUCCESS_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [message.id, message.kind, dismissFeedback]);

  return (
    <div
      role={message.kind === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex max-w-xs items-start gap-2 rounded-md border px-3 py-2 text-sm shadow-md
        ${
          message.kind === "error"
            ? "border-destructive bg-destructive text-destructive-foreground"
            : "border-border bg-foreground text-background"
        }`}
    >
      <span className="flex-1">{message.text}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dismissFeedback(message.id)}
        className="shrink-0 opacity-80 hover:opacity-100"
      >
        <X aria-hidden="true" size={14} />
      </button>
    </div>
  );
}
