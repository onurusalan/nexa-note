import { useEffect, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FolderOpen,
  ImageOff,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useAttachmentRepository } from "../../app/RepositoryContext";
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import { importAttachmentFile } from "../attachments/attachmentService";
import { parseAttachmentUri } from "../attachmentUri";
import { logDevError, toUserMessage } from "../errorMessages";
import { useCurrentPageId } from "./pageIdContext";
import { invoke } from "@tauri-apps/api/core";

export const IMAGE_WIDTH_PRESETS = [320, 640, 960] as const;
export const IMAGE_ALIGNMENTS = ["left", "center", "right"] as const;
export type ImageAlignment = (typeof IMAGE_ALIGNMENTS)[number];

/**
 * A custom local image block (Phase 2C1), built with BlockNote's official
 * `createReactBlockSpec` API rather than BlockNote's own stock `image`
 * block — the stock block's `<img>` has no `onError` handling and no
 * Replace/Remove affordance for a file that fails to load, which the task
 * explicitly requires (see docs/ATTACHMENT_ARCHITECTURE.md "Missing or
 * Moved Attachment"). `content: "none"` (no inline text) means this block
 * needs no `contentRef` at all, sidestepping the exact custom-block cursor-
 * placement risk category that caused the Phase 2B callout block to be
 * reverted.
 */
export const imageBlockSpec = createReactBlockSpec(
  {
    type: "image",
    propSchema: {
      url: { default: "" },
      name: { default: "" },
      caption: { default: "" },
      previewWidth: { default: 640 as number },
      textAlignment: { default: "left" as ImageAlignment, values: IMAGE_ALIGNMENTS },
    },
    content: "none",
  },
  {
    render: (props) => <ImageBlockView block={props.block} editor={props.editor} />,
  },
);

type LoadState = "idle" | "loading" | "loaded" | "missing" | "invalid-uri";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ImageBlockView({ block, editor }: { block: any; editor: any }) {
  const attachmentRepository = useAttachmentRepository();
  const pageId = useCurrentPageId();
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      .then((attachment) => resolveAttachmentDisplayUrl(attachment.relativePath))
      .then((resolved) => {
        if (requestIdRef.current !== requestId) return;
        setDisplayUrl(resolved);
        setState("loaded");
      })
      .catch((err: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logDevError("imageBlock.resolve", err);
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
      logDevError("imageBlock.import", err);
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
      const attachment = await attachmentRepository.getAttachmentById(attachmentId);
      await invoke("reveal_attachment_in_finder", { relativePath: attachment.relativePath });
    } catch (err) {
      logDevError("imageBlock.reveal", err);
      setError(toUserMessage(err));
    }
  }

  const alignment: ImageAlignment = block.props.textAlignment ?? "left";
  const justify =
    alignment === "center" ? "center" : alignment === "right" ? "flex-end" : "flex-start";

  return (
    <div
      className="nn-image-block"
      style={{ display: "flex", flexDirection: "column", justifyContent: justify }}
      contentEditable={false}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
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
          className="nn-image-placeholder"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          ) : (
            <ImageOff size={18} aria-hidden="true" />
          )}
          <span>{busy ? "Importing image…" : "Click to upload an image"}</span>
        </button>
      )}

      {state === "loading" && (
        <div className="nn-image-placeholder" role="status" aria-live="polite">
          <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          <span>Loading image…</span>
        </div>
      )}

      {(state === "missing" || state === "invalid-uri") && (
        <div className="nn-image-missing" role="alert">
          <ImageOff size={20} aria-hidden="true" />
          <div className="nn-image-missing-text">
            <strong>Image unavailable</strong>
            {block.props.name ? <span>{block.props.name}</span> : null}
          </div>
          <div className="nn-image-actions">
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              <RefreshCw size={14} aria-hidden="true" /> Replace
            </button>
            <button type="button" onClick={handleRemove}>
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          </div>
        </div>
      )}

      {state === "loaded" && displayUrl && (
        <figure className="nn-image-figure">
          <img
            src={displayUrl}
            alt={block.props.name || ""}
            style={{ width: block.props.previewWidth, maxWidth: "100%" }}
            draggable={false}
            onError={() => setState("missing")}
          />
          <div className="nn-image-toolbar" contentEditable={false}>
            <div className="nn-image-widths">
              {IMAGE_WIDTH_PRESETS.map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={block.props.previewWidth === w}
                  onClick={() => updateProps({ previewWidth: w })}
                >
                  {w}px
                </button>
              ))}
            </div>
            <div className="nn-image-align">
              <button
                type="button"
                aria-label="Align left"
                aria-pressed={alignment === "left"}
                onClick={() => updateProps({ textAlignment: "left" })}
              >
                <AlignLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Align center"
                aria-pressed={alignment === "center"}
                onClick={() => updateProps({ textAlignment: "center" })}
              >
                <AlignCenter size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Align right"
                aria-pressed={alignment === "right"}
                onClick={() => updateProps({ textAlignment: "right" })}
              >
                <AlignRight size={14} aria-hidden="true" />
              </button>
            </div>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              <RefreshCw size={14} aria-hidden="true" /> Replace
            </button>
            <button type="button" onClick={handleRevealInFinder}>
              <FolderOpen size={14} aria-hidden="true" /> Show in Finder
            </button>
            <button type="button" onClick={handleRemove}>
              <Trash2 size={14} aria-hidden="true" /> Remove
            </button>
          </div>
          <input
            type="text"
            className="nn-image-caption"
            aria-label="Image caption"
            placeholder="Add a caption…"
            defaultValue={block.props.caption ?? ""}
            onBlur={(event) => {
              if (event.target.value !== block.props.caption) {
                updateProps({ caption: event.target.value });
              }
            }}
          />
        </figure>
      )}

      {error && (
        <div role="alert" className="nn-image-error">
          {error}
        </div>
      )}
    </div>
  );
}
