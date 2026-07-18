import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { ExternalLink, File, FolderOpen, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useAttachmentRepository } from "../../app/RepositoryContext";
import { importAttachmentFile } from "../attachments/attachmentService";
import { parseAttachmentUri } from "../attachmentUri";
import { logDevError, toUserMessage } from "../errorMessages";
import { useCurrentPageId } from "./pageIdContext";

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
    <div className="nn-file-block" contentEditable={false}>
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
        <button
          type="button"
          className="nn-file-placeholder"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          ) : (
            <File size={18} aria-hidden="true" />
          )}
          <span>{busy ? "Importing file…" : "Click to upload a file"}</span>
        </button>
      )}

      {state === "loading" && (
        <div className="nn-file-placeholder" role="status" aria-live="polite">
          <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          <span>Loading file…</span>
        </div>
      )}

      {(state === "missing" || state === "invalid-uri") && (
        <div className="nn-file-missing" role="alert">
          <File size={20} aria-hidden="true" />
          <div className="nn-file-missing-text">
            <strong>File unavailable</strong>
            {block.props.name ? <span>{block.props.name}</span> : null}
          </div>
          <div className="nn-file-actions">
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              <RefreshCw size={14} aria-hidden="true" /> Replace
            </button>
            <button type="button" onClick={handleRemove}>
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          </div>
        </div>
      )}

      {state === "loaded" && meta && (
        <div className="nn-file-card">
          <div className="nn-file-card-icon">
            <File size={28} aria-hidden="true" />
          </div>
          <div className="nn-file-card-info">
            <strong className="nn-file-card-name">{meta.originalName}</strong>
            <span className="nn-file-card-meta">
              {extensionLabel(meta.originalName)} · {formatFileSize(meta.sizeBytes)} · Added{" "}
              {new Date(meta.addedAt).toLocaleDateString()}
            </span>
          </div>
          <div className="nn-file-card-actions">
            <button type="button" onClick={handleOpenExternal}>
              <ExternalLink size={14} aria-hidden="true" /> Open
            </button>
            <button type="button" onClick={handleRevealInFinder}>
              <FolderOpen size={14} aria-hidden="true" /> Show in Finder
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              <RefreshCw size={14} aria-hidden="true" /> Replace
            </button>
            <button type="button" onClick={handleRemove}>
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          </div>
          <input
            type="text"
            className="nn-file-caption"
            aria-label="File caption"
            placeholder="Add a caption…"
            defaultValue={block.props.caption ?? ""}
            onBlur={(event) => {
              if (event.target.value !== block.props.caption) {
                updateProps({ caption: event.target.value });
              }
            }}
          />
        </div>
      )}

      {error && (
        <div role="alert" className="nn-file-error">
          {error}
        </div>
      )}
    </div>
  );
}
