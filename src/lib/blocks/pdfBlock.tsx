import { useEffect, useMemo, useRef, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useAttachmentRepository } from "../../app/RepositoryContext";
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
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import { importAttachmentFile } from "../attachments/attachmentService";
import { parseAttachmentUri } from "../attachmentUri";
import { logDevError, toUserMessage } from "../errorMessages";
import { useCurrentPageId } from "./pageIdContext";
import { usePdfDocument } from "../pdf/usePdfDocument";
import { usePdfPageRender } from "../pdf/usePdfPageRender";
import { usePdfTextSearch } from "../pdf/usePdfTextSearch";
import {
  clampPageNumber,
  clampZoom,
  computeFitPageScale,
  computeFitWidthScale,
  DEFAULT_ZOOM,
  rotateLeft,
  rotateRight,
  zoomIn as stepZoomIn,
  zoomOut as stepZoomOut,
} from "../pdf/pdfViewerMath";

export const PDF_DISPLAY_MODES = ["card", "embedded"] as const;
export type PdfDisplayMode = (typeof PDF_DISPLAY_MODES)[number];
export const PDF_FIT_MODES = ["width", "page"] as const;
export type PdfFitMode = (typeof PDF_FIT_MODES)[number];

/**
 * A custom local PDF block (Phase B), following the same pattern as
 * `imageBlock.tsx` (Phase 2C1): `content: "none"` (no inline text, so no
 * `contentRef`/cursor-placement risk), a stable `nexanote://attachment/<uuid>`
 * URI in `url`, and only display preferences persisted — never viewer
 * state (current page, zoom, rotation, search query) or a runtime asset
 * URL. See docs/PDF_ARCHITECTURE.md "PDF Block Architecture".
 */
export const pdfBlockSpec = createReactBlockSpec(
  {
    type: "pdf",
    propSchema: {
      url: { default: "" },
      name: { default: "" },
      caption: { default: "" },
      displayMode: { default: "card" as PdfDisplayMode, values: PDF_DISPLAY_MODES },
      initialFitMode: { default: "width" as PdfFitMode, values: PDF_FIT_MODES },
    },
    content: "none",
  },
  {
    render: (props) => <PdfBlockView block={props.block} editor={props.editor} />,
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function PdfBlockView({ block, editor }: { block: any; editor: any }) {
  const attachmentRepository = useAttachmentRepository();
  const pageId = useCurrentPageId();
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sizeBytes, setSizeBytes] = useState<number | null>(null);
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
      .then((attachment) =>
        resolveAttachmentDisplayUrl(attachment.relativePath).then((resolved) => ({
          resolved,
          sizeBytes: attachment.sizeBytes,
        })),
      )
      .then(({ resolved, sizeBytes: size }) => {
        if (requestIdRef.current !== requestId) return;
        setDisplayUrl(resolved);
        setSizeBytes(size);
        setState("loaded");
      })
      .catch((err: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logDevError("pdfBlock.resolve", err);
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
      logDevError("pdfBlock.import", err);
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
      logDevError("pdfBlock.reveal", err);
      setError(toUserMessage(err));
    }
  }

  async function handleOpenExternal() {
    if (!attachmentId) return;
    try {
      await invoke("open_attachment_external", { attachmentId });
    } catch (err) {
      logDevError("pdfBlock.openExternal", err);
      setError(toUserMessage(err));
    }
  }

  const displayMode: PdfDisplayMode = block.props.displayMode ?? "card";
  const name: string = block.props.name || "PDF document";

  return (
    <div className="nn-pdf-block w-full" contentEditable={false} data-content-type="pdf">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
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
              <FileText size={18} aria-hidden="true" />
            )
          }
          label={busy ? "Importing PDF…" : "Click to upload a PDF"}
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
        />
      )}

      {state === "loading" && (
        <AttachmentLoadingState
          icon={<Loader2 className="nn-spin" size={18} aria-hidden="true" />}
          label="Loading PDF…"
        />
      )}

      {(state === "missing" || state === "invalid-uri") && (
        <AttachmentErrorState
          icon={<FileText size={20} aria-hidden="true" />}
          title="PDF unavailable"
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

      {state === "loaded" && displayUrl && (
        <div className="flex flex-col gap-1">
          {displayMode === "card" ? (
            <PdfCard
              url={displayUrl}
              name={name}
              sizeBytes={sizeBytes}
              busy={busy}
              onExpand={() => updateProps({ displayMode: "embedded" })}
              onReplace={() => fileInputRef.current?.click()}
              onReveal={handleRevealInFinder}
              onOpenExternal={handleOpenExternal}
              onRemove={handleRemove}
            />
          ) : (
            <PdfEmbeddedViewer
              url={displayUrl}
              name={name}
              initialFitMode={block.props.initialFitMode ?? "width"}
              busy={busy}
              onCollapse={() => updateProps({ displayMode: "card" })}
              onReplace={() => fileInputRef.current?.click()}
              onReveal={handleRevealInFinder}
              onOpenExternal={handleOpenExternal}
              onRemove={handleRemove}
            />
          )}
          <AttachmentCaptionInput
            ariaLabel="PDF caption"
            placeholder="Add a caption…"
            defaultValue={block.props.caption ?? ""}
            onCommit={(value) => updateProps({ caption: value })}
          />
        </div>
      )}

      {error && (
        <div role="alert" className="nn-pdf-error mt-1.5 text-xs text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

interface PdfCardProps {
  url: string;
  name: string;
  sizeBytes: number | null;
  busy: boolean;
  onExpand: () => void;
  onReplace: () => void;
  onReveal: () => void;
  onOpenExternal: () => void;
  onRemove: () => void;
}

function PdfCard({ url, name, sizeBytes, busy, onExpand, onReplace, onReveal, onOpenExternal, onRemove }: PdfCardProps) {
  const { state } = usePdfDocument(url);
  const numPages = state.status === "loaded" ? state.numPages : null;

  const metadata = [
    "PDF",
    sizeBytes !== null ? formatFileSize(sizeBytes) : null,
    numPages !== null ? `${numPages} page${numPages === 1 ? "" : "s"}` : null,
    state.status === "password-required" ? "Password protected" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <AttachmentCardShell testHookClassName="nn-pdf-card">
      <AttachmentIcon>
        <FileText size={22} aria-hidden="true" />
      </AttachmentIcon>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <AttachmentInfo
          title={name}
          metadata={metadata}
          titleTestHookClassName="nn-pdf-card-name"
          metadataTestHookClassName="nn-pdf-card-meta"
        />
        <AttachmentActions>
          <AttachmentAction icon={<Layers size={14} aria-hidden="true" />} label="Open" onClick={onExpand} primary />
          <AttachmentAction
            icon={<ExternalLink size={14} aria-hidden="true" />}
            label="Open externally"
            onClick={onOpenExternal}
          />
          <AttachmentAction
            icon={<FolderOpen size={14} aria-hidden="true" />}
            label="Show in Finder"
            onClick={onReveal}
          />
          <AttachmentAction
            icon={<RefreshCw size={14} aria-hidden="true" />}
            label="Replace"
            onClick={onReplace}
            disabled={busy}
          />
          <AttachmentAction icon={<Trash2 size={14} aria-hidden="true" />} label="Remove" onClick={onRemove} />
        </AttachmentActions>
      </div>
    </AttachmentCardShell>
  );
}

interface PdfEmbeddedViewerProps {
  url: string;
  name: string;
  initialFitMode: PdfFitMode;
  busy: boolean;
  onCollapse: () => void;
  onReplace: () => void;
  onReveal: () => void;
  onOpenExternal: () => void;
  onRemove: () => void;
}

function PdfEmbeddedViewer({
  url,
  name,
  initialFitMode,
  busy,
  onCollapse,
  onReplace,
  onReveal,
  onOpenExternal,
  onRemove,
}: PdfEmbeddedViewerProps) {
  const { state, submitPassword, cancelPassword } = usePdfDocument(url);
  const doc = state.status === "loaded" ? state.doc : null;
  const numPages = state.status === "loaded" ? state.numPages : 0;

  const [pageNumber, setPageNumber] = useState(1);
  const [pageInputValue, setPageInputValue] = useState("1");
  const [scale, setScale] = useState(DEFAULT_ZOOM);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [fitMode, setFitMode] = useState<PdfFitMode | null>(initialFitMode);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const render = usePdfPageRender(doc, pageNumber, scale, rotation, canvasRef);
  const search = usePdfTextSearch(doc, showSearch);

  useEffect(() => {
    setPageInputValue(String(pageNumber));
  }, [pageNumber]);

  useEffect(() => {
    if (numPages > 0) setPageNumber((p) => clampPageNumber(p, numPages));
  }, [numPages]);

  // Applies the initial fit mode once the first page's unscaled dimensions
  // are known, then reverts to "manual zoom" so subsequent zoom-in/out
  // clicks aren't immediately overridden by a resize-driven refit.
  useEffect(() => {
    if (!doc || !fitMode || !containerRef.current) return;
    let cancelled = false;
    void doc.getPage(1).then((page) => {
      if (cancelled) return;
      const viewport = page.getViewport({ scale: 1, rotation });
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      const containerHeight = containerRef.current?.clientHeight ?? 0;
      const next =
        fitMode === "width"
          ? computeFitWidthScale(containerWidth, viewport.width)
          : computeFitPageScale(containerWidth, containerHeight, viewport.width, viewport.height);
      setScale(next);
    });
    return () => {
      cancelled = true;
    };
  }, [doc, fitMode, rotation]);

  function goToPage(next: number) {
    setPageNumber(clampPageNumber(next, numPages));
  }

  function submitPageInput() {
    const parsed = Number(pageInputValue);
    const clamped = clampPageNumber(Number.isFinite(parsed) ? parsed : pageNumber, numPages);
    setPageNumber(clamped);
    // Explicitly resync the visible input text even when the clamped
    // target equals the already-current page number — React bails out of
    // re-running effects keyed on `pageNumber` when `setPageNumber` is
    // called with an unchanged value, which would otherwise leave an
    // out-of-range typed value (e.g. "999") visible after it was silently
    // clamped back to the current page.
    setPageInputValue(String(clamped));
  }

  const currentMatch = search.matches[search.matchIndex] ?? null;
  const currentMatchPage = currentMatch?.pageNumber ?? null;
  useEffect(() => {
    if (showSearch && currentMatchPage !== null) setPageNumber(clampPageNumber(currentMatchPage, numPages));
  }, [currentMatchPage, showSearch, numPages]);

  const toolbarButtonClass =
    "inline-flex shrink-0 items-center gap-1 rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40 aria-pressed:bg-muted aria-pressed:text-foreground";
  const toolbarTextButtonClass =
    "inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40";

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-muted/10" ref={containerRef}>
      <div
        className="flex flex-wrap items-center gap-x-1 gap-y-1.5 border-b border-border bg-muted/30 px-2 py-1.5"
        role="toolbar"
        aria-label="PDF controls"
      >
        <div className="nn-pdf-toolbar-group flex shrink-0 items-center gap-0.5 border-r border-border pr-2">
          <button
            type="button"
            aria-label="Previous page"
            className={toolbarButtonClass}
            onClick={() => goToPage(pageNumber - 1)}
            disabled={pageNumber <= 1}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Page number"
            className="w-10 rounded border border-border bg-background px-1 py-0.5 text-center text-xs text-foreground"
            value={pageInputValue}
            onChange={(e) => setPageInputValue(e.target.value)}
            onBlur={submitPageInput}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitPageInput();
              }
            }}
          />
          <span aria-hidden="true" className="whitespace-nowrap px-1 text-xs text-muted-foreground">
            / {numPages || "…"}
          </span>
          <button
            type="button"
            aria-label="Next page"
            className={toolbarButtonClass}
            onClick={() => goToPage(pageNumber + 1)}
            disabled={pageNumber >= numPages}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="nn-pdf-toolbar-group flex shrink-0 items-center gap-0.5 border-r border-border pr-2">
          <button
            type="button"
            aria-label="Zoom out"
            className={toolbarButtonClass}
            onClick={() => {
              setFitMode(null);
              setScale((s) => stepZoomOut(s));
            }}
          >
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="w-10 whitespace-nowrap text-center text-xs text-muted-foreground">
            {Math.round(clampZoom(scale) * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            className={toolbarButtonClass}
            onClick={() => {
              setFitMode(null);
              setScale((s) => stepZoomIn(s));
            }}
          >
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={toolbarTextButtonClass}
            aria-pressed={fitMode === "width"}
            onClick={() => setFitMode("width")}
          >
            Fit width
          </button>
          <button
            type="button"
            className={toolbarTextButtonClass}
            aria-pressed={fitMode === "page"}
            onClick={() => setFitMode("page")}
          >
            Fit page
          </button>
        </div>

        <div className="nn-pdf-toolbar-group flex shrink-0 items-center gap-0.5 border-r border-border pr-2">
          <button
            type="button"
            aria-label="Rotate left"
            className={toolbarButtonClass}
            onClick={() => setRotation((r) => rotateLeft(r))}
          >
            <RotateCcw size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Rotate right"
            className={toolbarButtonClass}
            onClick={() => setRotation((r) => rotateRight(r))}
          >
            <RotateCw size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Toggle thumbnails"
            className={toolbarButtonClass}
            aria-pressed={showThumbnails}
            onClick={() => setShowThumbnails((v) => !v)}
          >
            <Layers size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Toggle search"
            className={toolbarButtonClass}
            aria-pressed={showSearch}
            onClick={() => setShowSearch((v) => !v)}
          >
            <Search size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="nn-pdf-toolbar-group flex flex-wrap items-center gap-0.5">
          <button type="button" className={toolbarTextButtonClass} onClick={onOpenExternal}>
            <ExternalLink size={14} aria-hidden="true" /> Open externally
          </button>
          <button type="button" className={toolbarTextButtonClass} onClick={onReveal}>
            <FolderOpen size={14} aria-hidden="true" /> Reveal
          </button>
          <button type="button" className={toolbarTextButtonClass} onClick={onReplace} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> Replace
          </button>
          <button type="button" className={toolbarTextButtonClass} onClick={onRemove}>
            <Trash2 size={14} aria-hidden="true" /> Remove
          </button>
          <button type="button" className={toolbarTextButtonClass} onClick={onCollapse}>
            Collapse to card
          </button>
        </div>
      </div>

      {showSearch && (
        <PdfSearchPanel
          extracting={search.extracting}
          hasSearchableText={search.hasSearchableText}
          query={search.query}
          setQuery={search.setQuery}
          matches={search.matches}
          matchIndex={search.matchIndex}
          onNext={search.goToNext}
          onPrevious={search.goToPrevious}
          onClose={() => setShowSearch(false)}
        />
      )}

      <div className="flex max-h-[70vh] min-h-60">
        {showThumbnails && doc && (
          <PdfThumbnailSidebar doc={doc} numPages={numPages} currentPage={pageNumber} onSelectPage={goToPage} />
        )}

        <div className="relative flex flex-1 items-center justify-center overflow-auto bg-muted/5 p-4">
          {state.status === "loading" && (
            <div
              className="flex items-center gap-2 text-sm text-muted-foreground"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="nn-spin" size={18} aria-hidden="true" /> <span>Loading PDF…</span>
            </div>
          )}
          {state.status === "error" && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground" role="alert">
              <FileText size={20} aria-hidden="true" /> <span>This PDF could not be opened.</span>
            </div>
          )}
          {state.status === "password-required" && (
            <PdfPasswordPrompt
              name={name}
              incorrect={state.incorrect}
              onSubmit={submitPassword}
              onCancel={cancelPassword}
            />
          )}
          {doc && (
            <canvas
              ref={canvasRef}
              className="nn-pdf-canvas max-w-full shadow-md"
              role="img"
              aria-label={`Page ${pageNumber} of ${name}`}
            />
          )}
          {render.status === "rendering" && (
            <div className="absolute right-3 top-3 rounded-full bg-background/80 p-1.5 shadow" aria-hidden="true">
              <Loader2 className="nn-spin" size={16} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface PdfPasswordPromptProps {
  name: string;
  incorrect: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

function PdfPasswordPrompt({ name, incorrect, onSubmit, onCancel }: PdfPasswordPromptProps) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex w-full max-w-xs flex-col items-center gap-3 text-center"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
        setValue("");
      }}
    >
      <Lock size={22} aria-hidden="true" className="text-muted-foreground" />
      <p className="text-sm text-foreground">
        <span className="font-medium">{name}</span> is password protected.
      </p>
      <div className="flex w-full flex-col gap-1 text-left">
        <label htmlFor="nn-pdf-password-input" className="text-xs text-muted-foreground">
          Password
        </label>
        <input
          id="nn-pdf-password-input"
          type="password"
          autoComplete="off"
          className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-accent"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      {incorrect && (
        <p role="alert" className="text-xs text-destructive">
          Incorrect password.
        </p>
      )}
      <div className="flex w-full justify-center gap-2">
        <button
          type="button"
          className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:bg-accent/90"
        >
          Open
        </button>
      </div>
    </form>
  );
}

interface PdfSearchPanelProps {
  extracting: boolean;
  hasSearchableText: boolean | null;
  query: string;
  setQuery: (q: string) => void;
  matches: { pageNumber: number; snippet: string }[];
  matchIndex: number;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

function PdfSearchPanel({
  extracting,
  hasSearchableText,
  query,
  setQuery,
  matches,
  matchIndex,
  onNext,
  onPrevious,
  onClose,
}: PdfSearchPanelProps) {
  const current = matches[matchIndex] ?? null;
  const iconButtonClass =
    "inline-flex shrink-0 items-center justify-center rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40";
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/20 px-3 py-2"
      role="search"
    >
      <label htmlFor="nn-pdf-search-input" className="sr-only">
        Search in PDF
      </label>
      <input
        id="nn-pdf-search-input"
        type="text"
        placeholder="Search in this PDF…"
        className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-accent"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) onPrevious();
            else onNext();
          }
          if (e.key === "Escape") onClose();
        }}
      />
      <span aria-live="polite" className="nn-pdf-search-count shrink-0 whitespace-nowrap text-xs text-muted-foreground">
        {extracting
          ? "Searching…"
          : hasSearchableText === false
            ? "No searchable text was found in this PDF."
            : query.trim().length === 0
              ? ""
              : matches.length === 0
                ? "No matches"
                : `${matchIndex + 1} of ${matches.length}`}
      </span>
      <button
        type="button"
        aria-label="Previous match"
        className={iconButtonClass}
        onClick={onPrevious}
        disabled={matches.length === 0}
      >
        <ChevronLeft size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Next match"
        className={iconButtonClass}
        onClick={onNext}
        disabled={matches.length === 0}
      >
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {current && (
        <span className="min-w-0 flex-1 basis-full truncate text-xs italic text-muted-foreground">
          {current.snippet}
        </span>
      )}
      <button type="button" aria-label="Close search" className={iconButtonClass} onClick={onClose}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

interface PdfThumbnailSidebarProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc: any;
  numPages: number;
  currentPage: number;
  onSelectPage: (page: number) => void;
}

function PdfThumbnailSidebar({ doc, numPages, currentPage, onSelectPage }: PdfThumbnailSidebarProps) {
  const pageNumbers = useMemo(() => Array.from({ length: numPages }, (_, i) => i + 1), [numPages]);
  return (
    <div
      className="nn-pdf-thumbnails flex w-28 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border bg-muted/20 p-2"
      role="listbox"
      aria-label="Page thumbnails"
    >
      {pageNumbers.map((pageNumber) => (
        <PdfThumbnail
          key={pageNumber}
          doc={doc}
          pageNumber={pageNumber}
          active={pageNumber === currentPage}
          onSelect={() => onSelectPage(pageNumber)}
        />
      ))}
    </div>
  );
}

interface PdfThumbnailProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc: any;
  pageNumber: number;
  active: boolean;
  onSelect: () => void;
}

const THUMBNAIL_WIDTH = 96;

function PdfThumbnail({ doc, pageNumber, active, onSelect }: PdfThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // Lazy: a thumbnail only renders once it has actually scrolled into
    // view, so opening a large PDF's sidebar doesn't render hundreds of
    // pages at once — see docs/PDF_ARCHITECTURE.md "Thumbnail Sidebar".
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { root: el.parentElement, rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || rendered) return;
    let cancelled = false;
    void doc.getPage(pageNumber).then((page: { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: unknown) => { promise: Promise<void> } }) => {
      if (cancelled) return;
      const unscaled = page.getViewport({ scale: 1 });
      const scale = THUMBNAIL_WIDTH / unscaled.width;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      page.render({ canvas, canvasContext: ctx, viewport }).promise.then(() => {
        if (!cancelled) setRendered(true);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [visible, rendered, doc, pageNumber]);

  return (
    <button
      ref={rootRef}
      type="button"
      role="option"
      aria-selected={active}
      aria-label={`Page ${pageNumber}`}
      className={
        "nn-pdf-thumbnail flex flex-col items-center gap-1 rounded border p-1 text-[11px] text-muted-foreground hover:bg-muted " +
        (active ? "border-accent bg-accent/10 text-foreground" : "border-transparent")
      }
      onClick={onSelect}
    >
      {visible ? (
        <canvas ref={canvasRef} className="w-full rounded-sm border border-border bg-background" />
      ) : (
        <span className="aspect-3/4 w-full rounded-sm border border-dashed border-border bg-muted/40" />
      )}
      <span aria-hidden="true">{pageNumber}</span>
    </button>
  );
}
