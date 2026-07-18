import { useState } from "react";
import { CheckCircle2, FolderOpen, ShieldAlert, Trash2 } from "lucide-react";
import { useBackups } from "../hooks/useBackups";
import { Button } from "../components/ui/Button";
import { IconButton } from "../components/ui/IconButton";
import { LoadingState } from "../components/ui/LoadingState";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import type { BackupRecord, BackupStatus } from "../domain/version";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_LABELS: Record<BackupStatus, string> = {
  creating: "Creating…",
  ready: "Ready",
  invalid: "Invalid",
  failed: "Failed",
  restored: "Restored",
};

function StatusBadge({ status }: { status: BackupStatus }) {
  const tone =
    status === "ready" || status === "restored"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
      : status === "invalid" || status === "failed"
        ? "bg-destructive/10 text-destructive"
        : "bg-muted text-muted-foreground";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

function BackupRow({
  backup,
  busy,
  onVerify,
  onReveal,
  onRequestDelete,
}: {
  backup: BackupRecord;
  busy: boolean;
  onVerify: () => void;
  onReveal: () => void;
  onRequestDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{formatDate(backup.createdAt)}</span>
        <StatusBadge status={backup.status} />
      </div>
      <p className="text-xs text-muted-foreground">
        {backup.trigger === "manual" ? "Manual" : backup.trigger === "automatic" ? "Automatic" : "Before restore"}
        {" · "}
        {formatSize(backup.sizeBytes)}
        {" · "}
        {backup.pageCount} {backup.pageCount === 1 ? "page" : "pages"}
        {" · "}
        {backup.attachmentCount} {backup.attachmentCount === 1 ? "attachment" : "attachments"}
      </p>
      {backup.verifiedAt && (
        <p className="text-xs text-muted-foreground">Verified {formatDate(backup.verifiedAt)}</p>
      )}
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" onClick={onVerify} disabled={busy}>
          <ShieldAlert aria-hidden="true" size={14} className="mr-1" />
          Verify
        </Button>
        <IconButton label="Reveal in Finder" onClick={onReveal} disabled={busy}>
          <FolderOpen aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Delete backup" onClick={onRequestDelete} disabled={busy}>
          <Trash2 aria-hidden="true" size={16} />
        </IconButton>
      </div>
    </li>
  );
}

/**
 * `/backups` — verified local backups: list, create, verify, reveal in
 * Finder, delete. No restore action — see docs/BACKUP_AND_RECOVERY.md
 * "Known Limitations — Restore Deferred": backup restore is not
 * implemented in this phase, and this view deliberately never exposes a
 * functional restore button.
 */
export function BackupsView() {
  const {
    listState,
    isCreating,
    createError,
    createBackup,
    busyBackupId,
    actionError,
    verifyBackup,
    revealBackup,
    deleteBackup,
  } = useBackups();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  async function handleConfirmDelete() {
    if (!pendingDeleteId) return;
    await deleteBackup(pendingDeleteId);
    setPendingDeleteId(null);
  }

  const backups = listState.status === "success" ? listState.data : [];

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold text-foreground">Backups</h1>
        <Button onClick={() => void createBackup()} disabled={isCreating}>
          <CheckCircle2 aria-hidden="true" size={16} className="mr-1.5" />
          {isCreating ? "Creating backup…" : "Create backup now"}
        </Button>
      </div>
      <p className="mb-6 text-xs text-muted-foreground">
        Backups are stored locally on this computer, outside your document folder. Restore from a
        backup is not available yet.
      </p>

      {createError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {createError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {actionError}
        </p>
      )}

      {listState.status === "loading" && <LoadingState label="Loading backups…" />}
      {listState.status === "error" && <ErrorState message={listState.message} />}
      {listState.status === "success" && backups.length === 0 && (
        <EmptyState
          title="No backups yet"
          description="Create your first backup to have a verified, fully local copy of your workspace."
        />
      )}

      {listState.status === "success" && backups.length > 0 && (
        <ul aria-label="Backups" className="flex flex-col gap-2">
          {backups.map((backup) => (
            <BackupRow
              key={backup.id}
              backup={backup}
              busy={busyBackupId === backup.id}
              onVerify={() => void verifyBackup(backup.id)}
              onReveal={() => void revealBackup(backup.id)}
              onRequestDelete={() => setPendingDeleteId(backup.id)}
            />
          ))}
        </ul>
      )}

      <ConfirmationDialog
        open={pendingDeleteId !== null}
        title="Delete this backup?"
        description="This removes the backup archive from disk. Your current pages and files are not affected."
        confirmLabel="Delete"
        destructive
        isConfirming={busyBackupId === pendingDeleteId}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
}
