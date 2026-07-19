import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Scissors } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionProgress } from "../../components/documentTools/ConversionProgress";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputListActions } from "../../components/documentTools/OutputListActions";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { splitPdfFile, type SplitRangeInput } from "../../lib/documentTools/pdfSplit";
import { parsePageRanges } from "../../lib/documentTools/pageRanges";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput, MultiOutputJobState } from "../../lib/documentTools/jobTypes";

interface PdfQuickInfoDto {
  pageCount: number;
  encrypted: boolean;
}

type Mode = "every-page" | "custom";

function baseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, "") || "output";
}

/** `/document-tools/pdf-split` — extract/split pages from a single PDF. See docs/PDF_TOOLS.md. */
export function PdfSplitView() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [encrypted, setEncrypted] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("every-page");
  const [rangeExpression, setRangeExpression] = useState("");
  const [combine, setCombine] = useState(false);
  const [job, setJob] = useState<MultiOutputJobState>({ stage: "idle" });

  async function handleFileSelected(selected: File) {
    setFile(selected);
    setPageCount(null);
    setInfoError(null);
    setJob({ stage: "validating" });
    try {
      const buffer = await selected.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      const info = await invoke<PdfQuickInfoDto>("pdf_quick_info", { bytes });
      setPageCount(info.pageCount);
      setEncrypted(info.encrypted);
      setJob({ stage: "idle" });
    } catch (error) {
      logDevError("PdfSplitView.inspect", error);
      setInfoError(mapDocumentToolError(error));
      setJob({ stage: "idle" });
    }
  }

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (selected) void handleFileSelected(selected);
  }

  function buildRanges(): { ranges: SplitRangeInput[]; error: string | null } {
    if (!pageCount) return { ranges: [], error: "Select a PDF first." };
    const stem = file ? baseName(file.name) : "output";

    if (mode === "every-page") {
      const ranges: SplitRangeInput[] = Array.from({ length: pageCount }, (_, i) => ({
        fileStem: `${stem}-page-${i + 1}`,
        pages: [i + 1],
      }));
      return { ranges, error: null };
    }

    // Custom ranges.
    const whole = parsePageRanges(rangeExpression, pageCount);
    if (whole.status === "error") return { ranges: [], error: whole.message };

    if (combine) {
      return {
        ranges: [{ fileStem: `${stem}-extracted`, pages: whole.pages }],
        error: null,
      };
    }

    const segments = rangeExpression
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const ranges: SplitRangeInput[] = [];
    for (const segment of segments) {
      const parsed = parsePageRanges(segment, pageCount);
      if (parsed.status === "error") return { ranges: [], error: parsed.message };
      const label = segment.replace(/[^0-9-]/g, "");
      ranges.push({ fileStem: `${stem}-pages-${label}`, pages: parsed.pages });
    }
    return { ranges, error: null };
  }

  const { ranges: previewRanges, error: previewError } =
    job.stage === "completed" ? { ranges: [], error: null } : buildRanges();

  async function handleSplit() {
    if (!file) return;
    const { ranges, error } = buildRanges();
    if (error || ranges.length === 0) {
      setJob({ stage: "failed", message: error ?? "Nothing to split." });
      return;
    }
    setJob({ stage: "processing" });
    try {
      const outputs = await splitPdfFile(file, ranges);
      setJob({ stage: "finalizing" });
      setJob({ stage: "completed", outputs });
    } catch (err) {
      logDevError("PdfSplitView.split", err);
      setJob({ stage: "failed", message: mapDocumentToolError(err) });
    }
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (err) {
      logDevError("PdfSplitView.open", err);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (err) {
      logDevError("PdfSplitView.reveal", err);
    }
  }

  function handleStartAnother() {
    setFile(null);
    setPageCount(null);
    setEncrypted(false);
    setInfoError(null);
    setRangeExpression("");
    setCombine(false);
    setJob({ stage: "idle" });
  }

  const canSplit = !!file && !encrypted && !!pageCount && job.stage !== "processing";

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">Split PDF</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Extract pages or split a PDF into several files. Your source file is never modified.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        style={{ display: "none" }}
        onChange={handleFileInputChange}
      />

      {job.stage !== "completed" && (
        <>
          <div className="mb-4">
            <Button onClick={() => inputRef.current?.click()}>
              {file ? "Choose a different PDF…" : "Select a PDF…"}
            </Button>
          </div>

          {file && (
            <div className="mb-4 rounded-md border border-border p-2.5 text-sm">
              <div className="font-medium text-foreground">{file.name}</div>
              <div className="text-xs text-muted-foreground">
                {pageCount !== null && `${pageCount} page${pageCount === 1 ? "" : "s"}`}
                {encrypted && (
                  <span className="ml-1 text-destructive">Password-protected — can't be split.</span>
                )}
                {infoError && <span className="ml-1 text-destructive">{infoError}</span>}
              </div>
            </div>
          )}

          {file && pageCount !== null && !encrypted && (
            <>
              <div role="radiogroup" aria-label="Split mode" className="mb-4 flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="split-mode"
                    checked={mode === "every-page"}
                    onChange={() => setMode("every-page")}
                  />
                  Split every page into a separate file
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="split-mode"
                    checked={mode === "custom"}
                    onChange={() => setMode("custom")}
                  />
                  Custom page ranges
                </label>
              </div>

              {mode === "custom" && (
                <div className="mb-4 flex flex-col gap-2">
                  <label htmlFor="page-range-input" className="text-sm text-foreground">
                    Pages (e.g. 1-3,5,8-10)
                  </label>
                  <input
                    id="page-range-input"
                    type="text"
                    value={rangeExpression}
                    onChange={(e) => setRangeExpression(e.target.value)}
                    placeholder="1-3,5,8-10"
                    className="w-64 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
                  />
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={combine}
                      onChange={(e) => setCombine(e.target.checked)}
                    />
                    Combine all selected pages into a single file
                  </label>
                  {rangeExpression.trim().length > 0 && previewError && (
                    <ConversionError message={previewError} />
                  )}
                  {rangeExpression.trim().length > 0 && !previewError && (
                    <p className="text-xs text-muted-foreground">
                      Will create {previewRanges.length} file{previewRanges.length === 1 ? "" : "s"}.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          <Button
            onClick={() => void handleSplit()}
            disabled={!canSplit || (mode === "custom" && rangeExpression.trim().length === 0)}
          >
            <Scissors aria-hidden="true" size={16} className="mr-1.5" />
            Split PDF
          </Button>
        </>
      )}

      <div className="mt-4 flex flex-col gap-3">
        <ConversionProgress stage={job.stage} />
        {job.stage === "failed" && <ConversionError message={job.message} />}
        {job.stage === "completed" && (
          <OutputListActions
            outputs={job.outputs}
            onOpen={(output) => void handleOpen(output)}
            onReveal={(output) => void handleReveal(output)}
            onStartAnother={handleStartAnother}
          />
        )}
      </div>
    </div>
  );
}
