import { useEffect, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { useNavigate } from "react-router-dom";
import { LayoutGrid, Loader2, PenSquare, PlusSquare, Repeat } from "lucide-react";
import { useWhiteboardRepository } from "../../app/RepositoryContext";
import { useCurrentPageId } from "./pageIdContext";
import { logDevError, toUserMessage } from "../errorMessages";
import { WhiteboardPickerDialog } from "../../components/whiteboard/WhiteboardPickerDialog";
import type { Whiteboard } from "../../domain/whiteboard";

/**
 * A page block that embeds a reference to a full whiteboard
 * (`whiteboards.id`) rather than the whiteboard itself — the canvas is
 * never rendered inline. This is deliberate, not a shortcut: Excalidraw's
 * bundle must never be parsed just because a page containing this block
 * is opened (see docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading"), and a
 * full interactive canvas embedded inside a scrolling text document is a
 * poor editing experience regardless. The block instead renders a small,
 * static preview card and opens the real editor
 * (`/whiteboards/:id`, `WhiteboardEditorView` — already lazy-loaded on
 * its own) on click. Same `content: "none"` design as every other custom
 * block in this schema (`imageBlock.tsx` et al.).
 */
export const whiteboardBlockSpec = createReactBlockSpec(
  {
    type: "whiteboardNote",
    propSchema: {
      whiteboardId: { default: "" },
    },
    content: "none",
  },
  {
    render: (props) => <WhiteboardBlockView block={props.block} editor={props.editor} />,
  },
);

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; whiteboard: Whiteboard }
  | { status: "error"; message: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function WhiteboardBlockView({ block, editor }: { block: any; editor: any }) {
  const whiteboardRepository = useWhiteboardRepository();
  const pageId = useCurrentPageId();
  const navigate = useNavigate();
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const whiteboardId: string = block.props.whiteboardId ?? "";

  useEffect(() => {
    if (!whiteboardId) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    whiteboardRepository
      .getWhiteboardById(whiteboardId)
      .then((whiteboard) => {
        if (!cancelled) setState({ status: "ready", whiteboard });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logDevError("whiteboardBlock.load", error);
        setState({ status: "error", message: toUserMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [whiteboardId, whiteboardRepository]);

  async function attach(whiteboard: Whiteboard) {
    editor.updateBlock(block.id, { props: { ...block.props, whiteboardId: whiteboard.id } });
    try {
      await whiteboardRepository.linkPageWhiteboard(pageId, block.id, whiteboard.id);
    } catch (error) {
      logDevError("whiteboardBlock.link", error);
    }
  }

  async function handleCreateNew() {
    setBusy(true);
    try {
      const whiteboard = await whiteboardRepository.createWhiteboard();
      await attach(whiteboard);
    } catch (error) {
      logDevError("whiteboardBlock.create", error);
      setState({ status: "error", message: toUserMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  function handleChooseExisting(whiteboard: Whiteboard) {
    setPickerOpen(false);
    void attach(whiteboard);
  }

  function handleOpen() {
    if (whiteboardId) navigate(`/whiteboards/${whiteboardId}`);
  }

  return (
    <div className="nn-whiteboard-block" contentEditable={false}>
      {state.status === "idle" && (
        <div className="nn-whiteboard-placeholder">
          <LayoutGrid size={18} aria-hidden="true" />
          <span>Embed a whiteboard</span>
          <div className="nn-whiteboard-placeholder-actions">
            <button type="button" onClick={() => void handleCreateNew()} disabled={busy}>
              {busy ? (
                <Loader2 className="nn-spin" size={14} aria-hidden="true" />
              ) : (
                <PlusSquare size={14} aria-hidden="true" />
              )}
              Create new whiteboard
            </button>
            <button type="button" onClick={() => setPickerOpen(true)} disabled={busy}>
              Choose existing…
            </button>
          </div>
        </div>
      )}

      {state.status === "loading" && (
        <div className="nn-whiteboard-placeholder" role="status" aria-live="polite">
          <Loader2 className="nn-spin" size={18} aria-hidden="true" />
          <span>Loading whiteboard…</span>
        </div>
      )}

      {state.status === "error" && (
        <div className="nn-whiteboard-missing" role="alert">
          <span>{state.message}</span>
        </div>
      )}

      {state.status === "ready" && (
        <button type="button" className="nn-whiteboard-card" onClick={handleOpen}>
          <div className="nn-whiteboard-card-icon">
            {state.whiteboard.thumbnailDataUrl ? (
              <img
                src={state.whiteboard.thumbnailDataUrl}
                alt=""
                className="nn-whiteboard-card-thumbnail"
                draggable={false}
              />
            ) : (
              <PenSquare size={22} aria-hidden="true" />
            )}
          </div>
          <div className="nn-whiteboard-card-info">
            <strong>{state.whiteboard.title}</strong>
            <span>Whiteboard — click to open</span>
          </div>
        </button>
      )}

      {state.status === "ready" && (
        <div className="nn-whiteboard-card-actions">
          <button type="button" onClick={() => setPickerOpen(true)}>
            <Repeat size={14} aria-hidden="true" /> Change whiteboard
          </button>
        </div>
      )}

      <WhiteboardPickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleChooseExisting}
      />
    </div>
  );
}
