import { useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { ConfirmationDialog } from "../ui/ConfirmationDialog";
import { useVersionHistory } from "../../hooks/useVersionHistory";
import { parseStoredContent } from "../../lib/pageContentCodec";
import { computeVersionDiffSummary } from "../../lib/versionDiff";
import { MAX_VERSION_LABEL_LENGTH } from "../../domain/version";
import type { PageVersion, VersionSource } from "../../domain/version";
import type { EditorBlock } from "../../domain/pageContent";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const SOURCE_LABELS: Record<VersionSource, string> = {
  automatic: "Automatic",
  manual: "Manual",
  before_restore: "Before restore",
  recovered: "Recovered",
};

function SourceBadge({ source }: { source: VersionSource }) {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      {SOURCE_LABELS[source]}
    </span>
  );
}

function tryParseBlocks(version: PageVersion): EditorBlock[] | null {
  try {
    return parseStoredContent(version.pageId, version.contentJson, version.contentSchemaVersion);
  } catch {
    return null; // defensive: a version's own content should always parse; a safe empty preview beats a crash
  }
}

export interface VersionHistoryPanelProps {
  open: boolean;
  onClose: () => void;
  pageId: string;
  currentTitle: string;
  currentBlocks: EditorBlock[];
  onRestored: () => void;
}

/**
 * Newest-first list, read-only preview (plain-text — see
 * docs/VERSION_HISTORY_ARCHITECTURE.md "Preview Architecture" for why a
 * full non-editable BlockNote instance was deliberately not built in this
 * phase), a practical diff summary, and a guarded restore flow. Manual
 * "Save version" is always available, independent of automatic cooldown.
 */
export function VersionHistoryPanel({
  open,
  onClose,
  pageId,
  currentTitle,
  currentBlocks,
  onRestored,
}: VersionHistoryPanelProps) {
  const { listState, isSavingManual, manualSaveError, saveManualVersion, isRestoring, restoreError, restoreVersion } =
    useVersionHistory(pageId, open, onRestored);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [confirmingRestore, setConfirmingRestore] = useState(false);

  const versions = listState.status === "success" ? listState.data : [];
  const selected = versions.find((v) => v.id === selectedId) ?? null;
  const selectedBlocks = selected ? tryParseBlocks(selected) : null;
  const diff =
    selected && selectedBlocks
      ? computeVersionDiffSummary(currentTitle, currentBlocks, selected.title, selectedBlocks)
      : null;

  async function handleSaveVersion() {
    const ok = await saveManualVersion(labelDraft);
    if (ok) setLabelDraft("");
  }

  async function handleConfirmRestore() {
    if (!selected) return;
    const ok = await restoreVersion(selected.id);
    setConfirmingRestore(false);
    if (ok) {
      setSelectedId(null);
      onClose();
    }
  }

  return (
    <SidePanel open={open} titleId="version-history-title" title="Version history" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 rounded-md border border-border p-3">
          <label htmlFor="manual-version-label" className="text-xs font-medium text-muted-foreground">
            Save a version of the current content
          </label>
          <div className="flex gap-2">
            <input
              id="manual-version-label"
              type="text"
              placeholder="Label (optional)"
              value={labelDraft}
              maxLength={MAX_VERSION_LABEL_LENGTH}
              onChange={(e) => setLabelDraft(e.target.value)}
              className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-sm"
            />
            <Button size="sm" onClick={handleSaveVersion} disabled={isSavingManual}>
              {isSavingManual ? "Saving…" : "Save version"}
            </Button>
          </div>
          {manualSaveError && (
            <p role="alert" className="text-xs text-destructive">
              {manualSaveError}
            </p>
          )}
        </div>

        {listState.status === "loading" && (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
        {listState.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {listState.message}
          </p>
        )}
        {listState.status === "success" && versions.length === 0 && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <History aria-hidden="true" size={16} />
            No previous versions yet.
          </p>
        )}

        {listState.status === "success" && versions.length > 0 && (
          <ul aria-label="Versions" className="flex flex-col gap-1">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  aria-current={selectedId === version.id}
                  onClick={() => setSelectedId(version.id === selectedId ? null : version.id)}
                  className={`flex w-full flex-col gap-1 rounded-md border px-3 py-2 text-left text-sm transition-colors
                    ${selectedId === version.id ? "border-primary bg-muted" : "border-border hover:bg-muted"}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{formatDate(version.createdAt)}</span>
                    <SourceBadge source={version.source} />
                  </span>
                  {version.label && (
                    <span className="text-xs text-muted-foreground">{version.label}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        {selected && (
          <div className="flex flex-col gap-3 rounded-md border border-border p-3">
            <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
              Previewing an older version — read-only
            </p>
            <div>
              <p className="text-sm font-semibold">{selected.title.trim() || "Untitled"}</p>
              <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-muted-foreground">
                {selectedBlocks ? extractPlainTextPreview(selectedBlocks) : "This version's content could not be read."}
              </p>
            </div>
            {diff && (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <dt>Title</dt>
                <dd>{diff.titleChanged ? "Changed" : "Unchanged"}</dd>
                <dt>Words</dt>
                <dd>{formatDelta(diff.wordCountDelta)}</dd>
                <dt>Blocks</dt>
                <dd>{formatDelta(diff.blockCountDelta)}</dd>
                <dt>Attachments</dt>
                <dd>{formatDelta(diff.attachmentCountDelta)}</dd>
              </dl>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSelectedId(null)}>
                Close preview
              </Button>
              <Button
                size="sm"
                onClick={() => setConfirmingRestore(true)}
                disabled={isRestoring}
              >
                <RotateCcw aria-hidden="true" size={14} className="mr-1" />
                Restore this version
              </Button>
            </div>
            {restoreError && (
              <p role="alert" className="text-xs text-destructive">
                {restoreError}
              </p>
            )}
          </div>
        )}
      </div>

      <ConfirmationDialog
        open={confirmingRestore}
        title="Restore this version?"
        description="The current content will be replaced. A safety snapshot of what's there now will be saved first, so this can be undone."
        confirmLabel="Restore"
        isConfirming={isRestoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => setConfirmingRestore(false)}
      />
    </SidePanel>
  );
}

function formatDelta(delta: number): string {
  if (delta === 0) return "No change";
  return delta > 0 ? `+${delta}` : `${delta}`;
}

function extractPlainTextPreview(blocks: EditorBlock[]): string {
  // Local, preview-only plain text (not the codec's storage-oriented
  // `extractPlainText`, though it happens to share the same recursive
  // shape) — kept inline since this is purely a display concern.
  const lines: string[] = [];
  const visit = (list: EditorBlock[]) => {
    for (const block of list) {
      const b = block as unknown as { content?: unknown; children?: unknown };
      if (Array.isArray(b.content)) {
        const text = (b.content as Array<{ text?: unknown }>)
          .map((n) => (typeof n.text === "string" ? n.text : ""))
          .join("");
        if (text.length > 0) lines.push(text);
      }
      if (Array.isArray(b.children)) visit(b.children as EditorBlock[]);
    }
  };
  visit(blocks);
  return lines.length > 0 ? lines.join("\n") : "(No text content)";
}
