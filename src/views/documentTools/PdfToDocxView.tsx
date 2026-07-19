import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, FileText } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputActions } from "../../components/documentTools/OutputActions";
import { convertPdfToDocx, scannedPageSummary } from "../../lib/documentTools/pdfToDocx";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput, JobState } from "../../lib/documentTools/jobTypes";

function baseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, "") || "output";
}

/** `/document-tools/pdf-to-docx` — text-focused PDF to editable DOCX. Never claims pixel-perfect conversion. See docs/PDF_TO_DOCX.md. */
export function PdfToDocxView() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<[number, number] | null>(null);
  const [outputFileName, setOutputFileName] = useState("converted.docx");
  const [job, setJob] = useState<JobState>({ stage: "idle" });
  const [scannedDetected, setScannedDetected] = useState(false);

  async function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    setFile(selected);
    setSummary(null);
    setScannedDetected(false);
    setOutputFileName(`${baseName(selected.name)}.docx`);
    setJob({ stage: "validating" });
    try {
      const result = await scannedPageSummary(selected);
      setSummary(result);
      setJob({ stage: "idle" });
    } catch (error) {
      logDevError("PdfToDocxView.summary", error);
      setJob({ stage: "failed", message: mapDocumentToolError(error) });
    }
  }

  const [pagesWithText, totalPages] = summary ?? [0, 0];
  const likelyScanned = summary !== null && totalPages > 0 && pagesWithText === 0;

  async function handleConvert() {
    if (!file) return;
    setJob({ stage: "processing" });
    setScannedDetected(false);
    try {
      const result = await convertPdfToDocx(file, outputFileName);
      if (result.status === "scannedPdfDetected") {
        setScannedDetected(true);
        setJob({ stage: "idle" });
        return;
      }
      setJob({ stage: "completed", output: result.output });
    } catch (error) {
      logDevError("PdfToDocxView.convert", error);
      setJob({ stage: "failed", message: mapDocumentToolError(error) });
    }
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfToDocxView.open", error);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfToDocxView.reveal", error);
    }
  }

  function handleStartAnother() {
    setFile(null);
    setSummary(null);
    setScannedDetected(false);
    setOutputFileName("converted.docx");
    setJob({ stage: "idle" });
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">PDF to editable DOCX — text focused</h1>
      </div>
      <p className="mb-4 max-w-xl text-xs text-muted-foreground">
        Recovers editable text, paragraphs, and page breaks. This is <strong>not</strong> a
        pixel-perfect conversion — layout, fonts, tables, and images are not reproduced. Your
        source PDF is never modified.
      </p>

      <input
        type="file"
        accept="application/pdf,.pdf"
        id="pdf-to-docx-input"
        style={{ display: "none" }}
        onChange={(e) => void handleFileInputChange(e)}
      />

      {job.stage !== "completed" && (
        <>
          <div className="mb-4">
            <Button onClick={() => document.getElementById("pdf-to-docx-input")?.click()}>
              {file ? "Choose a different PDF…" : "Select a PDF…"}
            </Button>
          </div>

          {summary && (
            <div className="mb-4 max-w-md rounded-md border border-border p-3 text-sm">
              <p className="mb-1 text-foreground">{file?.name}</p>
              <p className="text-xs text-muted-foreground">
                {totalPages} page{totalPages === 1 ? "" : "s"} · {pagesWithText} with selectable
                text
              </p>
              {likelyScanned && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  This PDF appears to contain scanned pages. Editable text cannot be extracted
                  without OCR.
                </p>
              )}
            </div>
          )}

          {file && (
            <div className="mb-4 flex items-center gap-2">
              <label htmlFor="pdf-to-docx-output-name" className="text-sm text-foreground">
                Output file name
              </label>
              <input
                id="pdf-to-docx-output-name"
                type="text"
                value={outputFileName}
                onChange={(e) => setOutputFileName(e.target.value)}
                className="w-56 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
              />
            </div>
          )}

          <Button
            onClick={() => void handleConvert()}
            disabled={!file || job.stage === "processing" || likelyScanned}
          >
            <FileText aria-hidden="true" size={16} className="mr-1.5" />
            Convert to DOCX
          </Button>
        </>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {job.stage === "processing" && (
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            Converting…
          </p>
        )}
        {scannedDetected && (
          <ConversionError message="This PDF appears to contain scanned pages. Editable text cannot be extracted without OCR." />
        )}
        {job.stage === "failed" && <ConversionError message={job.message} />}
        {job.stage === "completed" && (
          <OutputActions
            output={job.output}
            onOpen={() => void handleOpen(job.output)}
            onReveal={() => void handleReveal(job.output)}
            onStartAnother={handleStartAnother}
          />
        )}
      </div>
    </div>
  );
}
