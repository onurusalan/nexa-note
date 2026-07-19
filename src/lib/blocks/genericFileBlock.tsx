import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { ExternalLink, File, FolderOpen, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useAttachmentRepository } from "../../app/RepositoryContext";
import { importAttachmentFile } from "../attachments/attachmentService";
import { parseAttachmentUri } from "../attachmentUri";
import { logDevError, toUserMessage } from "../errorMessages";
import { useCurrentPageId } from "./pageIdContext";
import {
  AttachmentAction,
  AttachmentActions,
  AttachmentCaptionInput,
  AttachmentCardShell,
  AttachmentErrorState,
  AttachmentIcon,
  AttachmentInfo,
  AttachmentLoadingState,
  AttachmentUploadPlaceholder,
} from "../../components/attachments/AttachmentCard";

/**
 * A custom local generic-file block (Phase B) for the conservative
 * allow-list in docs/PDF_ARCHITECTURE.md "Supported Generic File
 * Formats" (txt/md/csv/json/zip/docx/xlsx/pptx). No in-app preview is
 * offered — this deliberately renders only a professional file card
 * (icon, name, type, size, actions), matching the task's "do not claim
 * file contents can be previewed" requirement. Same `content: "none"`/
 * stable-URI/no-runtime-state design as `imageBlock.tsx`/`pdfBlock.tsx`.
 */
export const genericFileBlockSpec = createReactBlockSpec(
  {
    type: "genericFile",
    propSchema: {
      url: { default: "" },
      name: { default: "" },
      caption: { default: "" },
    },
    content: "none",
  },
  {
    render: (props) => <GenericFileBlockView block={props.block} editor={props.editor} />,
  },
);

type LoadState = "idle" | "loading" | "loaded" | "missing" | "invalid-uri";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unitIndex]}`;
}

function extensionLabel(originalName: string): string {
  const ext = originalName.includes(".") ? originalName.split(".").pop() : undefined;
  return ext ? ext.toUpperCase() : "FILE";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function GenericFileBlockView({ block, editor }: { block: any; editor: any }) {
  const attachmentRepository = useAttachmentRepository();
  const pageId = useCurrentPageId();
  const [state, setState] = useState<LoadState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ sizeBytes: number; originalName: string; addedAt: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const url: string = block.props.url ?? "";
  const attachmentId = parseAttachmentUri(url);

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
      .then((attachment) => {
        if (requestIdRef.current !== requestId) return;
        setMeta({
          sizeBytes: attachment.sizeBytes,
          originalName: attachment.originalName,
          addedAt: attachment.createdAt,
        });
        setState("loaded");
      })
      .catch((err: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logDevError("genericFileBlock.resolve", err);
        setState("missing");
      });
  }, [url, attachmentId, attachmentRepository]);

  function updateProps(patch: Record<string, unknown>) {
    editor.updateBlock(block.id, { props: { ...block.props, ...patch } });
  }

  async function handleFileSelected(file: File) {
    setBusy(true);
    setError(null);
    try {
      const { uri } = await importAttachmentFile(file, pageId, attachmentRepository);
      updateProps({ url: uri, name: file.name });
    } catch (err) {
      logDevError("genericFileBlock.import", err);
      setError(toUserMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function handleRemove() {
    editor.removeBlocks([block.id]);
  }

  async function handleRevealInFinder() {
    if (!attachmentId) return;
    try {
      await invoke("reveal_attachment_in_finder", { attachmentId });
    } catch (err) {
      logDevError("genericFileBlock.reveal", err);
      setError(toUserMessage(err));
    }
  }

  async function handleOpenExternal() {
    if (!attachmentId) return;
    try {
      await invoke("open_attachment_external", { attachmentId });
    } catch (err) {
      logDevError("genericFileBlock.openExternal", err);
      setError(toUserMessage(err));
    }
  }

  return (
    <div className="nn-file-block w-full" contentEditable={false} data-content-type="genericFile">
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.json,.csv,.zip,.docx,.xlsx,.pptx"
        style={{ display: "none" }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleFileSelected(file);
        }}
      />

      {state === "idle" && (
        <AttachmentUploadPlaceholder
          icon={
            busy ? (
              <Loader2 className="nn-spin" size={18} aria-hidden="true" />
            ) : (
              <File size={18} aria-hidden="true" />
            )
          }
          label={busy ? "Importing file…" : "Click to upload a file"}
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
        />
      )}

      {state === "loading" && (
        <AttachmentLoadingState
          icon={<Loader2 className="nn-spin" size={18} aria-hidden="true" />}
          label="Loading file…"
        />
      )}

      {(state === "missing" || state === "invalid-uri") && (
        <AttachmentErrorState
          icon={<File size={20} aria-hidden="true" />}
          title="File unavailable"
          subtitle={block.props.name || null}
        >
          <AttachmentAction
            icon={<RefreshCw size={14} aria-hidden="true" />}
            label="Replace"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          />
          <AttachmentAction
            icon={<Trash2 size={14} aria-hidden="true" />}
            label="Remove"
            onClick={handleRemove}
          />
        </AttachmentErrorState>
      )}

      {state === "loaded" && meta && (
        <div className="flex flex-col gap-1">
          <AttachmentCardShell testHookClassName="nn-file-card">
            <AttachmentIcon>
              <File size={22} aria-hidden="true" />
            </AttachmentIcon>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <AttachmentInfo
                title={meta.originalName}
                metadata={`${extensionLabel(meta.originalName)} · ${formatFileSize(meta.sizeBytes)} · Added ${new Date(meta.addedAt).toLocaleDateString()}`}
                titleTestHookClassName="nn-file-card-name"
                metadataTestHookClassName="nn-file-card-meta"
              />
              <AttachmentActions>
                <AttachmentAction
                  icon={<ExternalLink size={14} aria-hidden="true" />}
                  label="Open"
                  onClick={handleOpenExternal}
                  primary
                />
                <AttachmentAction
                  icon={<FolderOpen size={14} aria-hidden="true" />}
                  label="Show in Finder"
                  onClick={handleRevealInFinder}
                />
                <AttachmentAction
                  icon={<RefreshCw size={14} aria-hidden="true" />}
                  label="Replace"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                />
                <AttachmentAction
                  icon={<Trash2 size={14} aria-hidden="true" />}
                  label="Remove"
                  onClick={handleRemove}
                />
              </AttachmentActions>
            </div>
          </AttachmentCardShell>
          <AttachmentCaptionInput
            ariaLabel="File caption"
            placeholder="Add a caption…"
            defaultValue={block.props.caption ?? ""}
            onCommit={(value) => updateProps({ caption: value })}
          />
        </div>
      )}

      {error && (
        <div role="alert" className="nn-file-error mt-1.5 text-xs text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}
