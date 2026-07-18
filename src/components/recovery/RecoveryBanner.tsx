import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../ui/Button";
import { ConfirmationDialog } from "../ui/ConfirmationDialog";
import { useRecoveryRepository } from "../../app/RepositoryContext";
import { logDevError, toUserMessage } from "../../lib/errorMessages";
import { parseStoredContent } from "../../lib/pageContentCodec";
import type { RecoveryDraft } from "../../domain/version";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function extractPreviewText(draft: RecoveryDraft): string {
  try {
    const blocks = parseStoredContent(draft.pageId, draft.contentJson, draft.contentSchemaVersion);
    const lines: string[] = [];
    const visit = (list: typeof blocks) => {
      for (const block of list) {
        const b = block as unknown as { content?: unknown; children?: unknown };
        if (Array.isArray(b.content)) {
          const text = (b.content as Array<{ text?: unknown }>)
            .map((n) => (typeof n.text === "string" ? n.text : ""))
            .join("");
          if (text.length > 0) lines.push(text);
        }
        if (Array.isArray(b.children)) visit(b.children as typeof blocks);
      }
    };
    visit(blocks);
    return lines.length > 0 ? lines.join("\n") : "(No text content)";
  } catch {
    return "This draft's content could not be read.";
  }
}

export interface RecoveryBannerProps {
  draft: RecoveryDraft;
  onResolved: (restored: boolean) => void;
}

/**
 * Non-blocking banner shown when `useRecoveryDetection` finds a draft that
 * genuinely differs from canonical content — see
 * docs/BACKUP_AND_RECOVERY.md "Recovery Detection"/"Recovery Preview"/
 * "Recovery Restore"/"Recovery Discard". Never auto-restores; both Restore
 * and Discard require an explicit click (Discard additionally requires
 * confirmation, since it is destructive to the draft).
 */
export function RecoveryBanner({ draft, onResolved }: RecoveryBannerProps) {
  const recoveryRepository = useRecoveryRepository();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleRestore() {
    setIsRestoring(true);
    setErrorMessage(null);
    try {
      await recoveryRepository.restoreDraft(draft.pageId);
      onResolved(true);
    } catch (error) {
      logDevError("RecoveryBanner.restore", error);
      setErrorMessage(toUserMessage(error));
    } finally {
      setIsRestoring(false);
    }
  }

  async function handleConfirmDiscard() {
    setIsDiscarding(true);
    setErrorMessage(null);
    try {
      await recoveryRepository.discardDraft(draft.pageId);
      setConfirmingDiscard(false);
      onResolved(false);
    } catch (error) {
      logDevError("RecoveryBanner.discard", error);
      setErrorMessage(toUserMessage(error));
      setConfirmingDiscard(false);
    } finally {
      setIsDiscarding(false);
    }
  }

  return (
    <div
      role="alert"
      className="mb-4 flex flex-col gap-2 rounded-md border border-amber-400/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
        <p>
          Unsaved changes from a previous session were found (from {formatDate(draft.updatedAt)}).
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setPreviewOpen((v) => !v)}>
          {previewOpen ? "Hide preview" : "Preview"}
        </Button>
        <Button size="sm" onClick={handleRestore} disabled={isRestoring || isDiscarding}>
          {isRestoring ? "Restoring…" : "Restore changes"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setConfirmingDiscard(true)}
          disabled={isRestoring || isDiscarding}
        >
          Discard
        </Button>
      </div>
      {previewOpen && (
        <div className="rounded-md border border-amber-400/40 bg-background/60 p-2">
          <p className="text-xs font-semibold">{draft.title.trim() || "Untitled"}</p>
          <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground">
            {extractPreviewText(draft)}
          </p>
        </div>
      )}
      {errorMessage && (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage}
        </p>
      )}

      <ConfirmationDialog
        open={confirmingDiscard}
        title="Discard these changes?"
        description="This only removes the recovered draft — your currently saved content is not affected."
        confirmLabel="Discard"
        destructive
        isConfirming={isDiscarding}
        onConfirm={handleConfirmDiscard}
        onCancel={() => setConfirmingDiscard(false)}
      />
    </div>
  );
}
