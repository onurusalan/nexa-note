import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, FileImage } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputListActions } from "../../components/documentTools/OutputListActions";
import { usePdfDocument } from "../../lib/pdf/usePdfDocument";
import {
  renderPdfPagesToImages,
  savePdfToImagesOutputs,
  type ImageFormat,
} from "../../lib/documentTools/pdfToImages";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { parsePageRanges } from "../../lib/documentTools/pageRanges";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput } from "../../lib/documentTools/jobTypes";

type ScalePreset = "screen" | "print" | "high";
const SCALE_BY_PRESET: Record<ScalePreset, number> = {
  screen: 1,
  print: 150 / 72,
  high: 300 / 72,
};

type Stage =
  | { status: "idle" }
  | { status: "rendering"; done: number; total: number }
  | { status: "completed"; outputs: DocumentToolOutput[] }
  | { status: "failed"; message: string };

/** `/document-tools/pdf-to-images` — render PDF pages to PNG/JPEG entirely client-side via PDF.js. See docs/PDF_TOOLS.md. */
export function PdfToImagesView() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const { state } = usePdfDocument(objectUrl);
  const [rangeMode, setRangeMode] = useState<"all" | "custom">("all");
  const [rangeExpression, setRangeExpression] = useState("");
  const [scalePreset, setScalePreset] = useState<ScalePreset>("print");
  const [format, setFormat] = useState<ImageFormat>("png");
  const [jpegQuality, setJpegQuality] = useState(0.85);
  const [stage, setStage] = useState<Stage>({ status: "idle" });
  const cancelRef = useRef(false);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    setFile(selected);
    setObjectUrl(URL.createObjectURL(selected));
    setStage({ status: "idle" });
  }

  const numPages = state.status === "loaded" ? state.numPages : null;
  const encrypted = state.status === "password-required";
  const loadError = state.status === "error" ? state.message : null;

  function resolvePageNumbers(): { pages: number[]; error: string | null } {
    if (!numPages) return { pages: [], error: "Select a PDF first." };
    if (rangeMode === "all") {
      return { pages: Array.from({ length: numPages }, (_, i) => i + 1), error: null };
    }
    const parsed = parsePageRanges(rangeExpression, numPages);
    if (parsed.status === "error") return { pages: [], error: parsed.message };
    return { pages: parsed.pages, error: null };
  }

  async function handleExport() {
    if (!objectUrl) return;
    const { pages, error } = resolvePageNumbers();
    if (error || pages.length === 0) {
      setStage({ status: "failed", message: error ?? "Nothing to export." });
      return;
    }
    cancelRef.current = false;
    setStage({ status: "rendering", done: 0, total: pages.length });
    try {
      const rendered = await renderPdfPagesToImages(objectUrl, pages, {
        scale: SCALE_BY_PRESET[scalePreset],
        format,
        jpegQuality,
        isCancelled: () => cancelRef.current,
        onPageDone: (done, total) => setStage({ status: "rendering", done, total }),
      });
      if (cancelRef.current) {
        setStage({ status: "idle" });
        return;
      }
      const outputs = await savePdfToImagesOutputs(rendered);
      setStage({ status: "completed", outputs });
    } catch (error) {
      logDevError("PdfToImagesView.export", error);
      setStage({ status: "failed", message: mapDocumentToolError(error) });
    }
  }

  function handleCancel() {
    cancelRef.current = true;
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfToImagesView.open", error);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfToImagesView.reveal", error);
    }
  }

  function handleStartAnother() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    setFile(null);
    setObjectUrl(null);
    setRangeMode("all");
    setRangeExpression("");
    setStage({ status: "idle" });
  }

  const { error: previewError, pages: previewPages } =
    stage.status === "completed" ? { error: null, pages: [] } : resolvePageNumbers();

  const canExport = !!numPages && !encrypted && stage.status !== "rendering";

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">PDF to Images</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Export each page as a PNG or JPEG image — rendered locally, page by page.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        style={{ display: "none" }}
        onChange={handleFileInputChange}
      />

      {stage.status !== "completed" && (
        <>
          <div className="mb-4">
            <Button onClick={() => inputRef.current?.click()}>
              {file ? "Choose a different PDF…" : "Select a PDF…"}
            </Button>
          </div>

          {file && state.status === "loading" && (
            <p className="mb-4 text-sm text-muted-foreground">Loading…</p>
          )}
          {loadError && <ConversionError message={loadError} />}
          {encrypted && (
            <ConversionError message="This PDF is password-protected and can't be exported yet." />
          )}

          {numPages !== null && !encrypted && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">{numPages} page{numPages === 1 ? "" : "s"}</p>

              <div role="radiogroup" aria-label="Pages to export" className="mb-4 flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="pdf-to-images-mode"
                    checked={rangeMode === "all"}
                    onChange={() => setRangeMode("all")}
                  />
                  All pages
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="pdf-to-images-mode"
                    checked={rangeMode === "custom"}
                    onChange={() => setRangeMode("custom")}
                  />
                  Page range
                </label>
              </div>

              {rangeMode === "custom" && (
                <div className="mb-4 flex flex-col gap-2">
                  <label htmlFor="pdf-to-images-range" className="text-sm text-foreground">
                    Pages (e.g. 1-3,5,8-10)
                  </label>
                  <input
                    id="pdf-to-images-range"
                    type="text"
                    value={rangeExpression}
                    onChange={(e) => setRangeExpression(e.target.value)}
                    placeholder="1-3,5,8-10"
                    className="w-64 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
                  />
                  {rangeExpression.trim().length > 0 && previewError && (
                    <ConversionError message={previewError} />
                  )}
                  {rangeExpression.trim().length > 0 && !previewError && (
                    <p className="text-xs text-muted-foreground">
                      Will export {previewPages.length} page{previewPages.length === 1 ? "" : "s"}.
                    </p>
                  )}
                </div>
              )}

              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs text-foreground">
                  Quality / DPI
                  <select
                    value={scalePreset}
                    onChange={(e) => setScalePreset(e.target.value as ScalePreset)}
                    className="rounded border border-border bg-background px-2 py-1 text-sm"
                  >
                    <option value="screen">Screen (72 DPI)</option>
                    <option value="print">Print (150 DPI)</option>
                    <option value="high">High (300 DPI)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-foreground">
                  Format
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as ImageFormat)}
                    className="rounded border border-border bg-background px-2 py-1 text-sm"
                  >
                    <option value="png">PNG</option>
                    <option value="jpeg">JPEG</option>
                  </select>
                </label>
                {format === "jpeg" && (
                  <label className="flex flex-col gap-1 text-xs text-foreground">
                    JPEG quality
                    <input
                      type="range"
                      min={0.3}
                      max={1}
                      step={0.05}
                      value={jpegQuality}
                      onChange={(e) => setJpegQuality(Number(e.target.value))}
                    />
                  </label>
                )}
              </div>

              <Button onClick={() => void handleExport()} disabled={!canExport}>
                <FileImage aria-hidden="true" size={16} className="mr-1.5" />
                Export images
              </Button>
            </>
          )}
        </>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {stage.status === "rendering" && (
          <div
            className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
            role="status"
            aria-live="polite"
          >
            <span>
              Rendering page {stage.done} of {stage.total}…
            </span>
            <button
              type="button"
              className="ml-auto text-xs text-muted-foreground underline hover:text-foreground"
              onClick={handleCancel}
            >
              Cancel
            </button>
          </div>
        )}
        {stage.status === "failed" && <ConversionError message={stage.message} />}
        {stage.status === "completed" && (
          <OutputListActions
            outputs={stage.outputs}
            onOpen={(output) => void handleOpen(output)}
            onReveal={(output) => void handleReveal(output)}
            onStartAnother={handleStartAnother}
          />
        )}
      </div>
    </div>
  );
}
