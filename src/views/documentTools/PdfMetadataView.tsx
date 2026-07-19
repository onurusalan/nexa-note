import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Clipboard, FileText, FolderOpen } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { inspectPdfFile, metadataToJson, type PdfInfo } from "../../lib/documentTools/pdfMetadata";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { savePdfToImagesOutputs } from "../../lib/documentTools/pdfToImages";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput } from "../../lib/documentTools/jobTypes";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right text-foreground">{value ?? "—"}</span>
    </div>
  );
}

/** `/document-tools/pdf-metadata` — real PDF Info-dictionary/page/encryption inspection. See docs/PDF_TOOLS.md. */
export function PdfMetadataView() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<PdfInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [exportOutput, setExportOutput] = useState<DocumentToolOutput | null>(null);

  async function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    setFile(selected);
    setInfo(null);
    setError(null);
    setExportOutput(null);
    try {
      const result = await inspectPdfFile(selected);
      setInfo(result);
    } catch (err) {
      logDevError("PdfMetadataView.inspect", err);
      setError(mapDocumentToolError(err));
    }
  }

  async function handleCopy() {
    if (!file || !info) return;
    const json = metadataToJson(file.name, file.size, info);
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus("Copied metadata to clipboard.");
    } catch (err) {
      logDevError("PdfMetadataView.copy", err);
      setCopyStatus("Could not copy to clipboard.");
    }
  }

  async function handleExportJson() {
    if (!file || !info) return;
    const json = metadataToJson(file.name, file.size, info);
    try {
      const [output] = await savePdfToImagesOutputs([
        { fileName: `${file.name.replace(/\.pdf$/i, "")}-metadata.json`, bytes: new TextEncoder().encode(json) },
      ]);
      setExportOutput(output);
    } catch (err) {
      logDevError("PdfMetadataView.export", err);
      setError(mapDocumentToolError(err));
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">PDF metadata</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Inspect a PDF's title, author, page count, and more — nothing leaves this device.
      </p>

      <input
        type="file"
        accept="application/pdf,.pdf"
        id="pdf-metadata-input"
        style={{ display: "none" }}
        onChange={(e) => void handleFileInputChange(e)}
      />
      <div className="mb-4">
        <Button onClick={() => document.getElementById("pdf-metadata-input")?.click()}>
          {file ? "Choose a different PDF…" : "Select a PDF…"}
        </Button>
      </div>

      {error && <ConversionError message={error} />}

      {info && file && (
        <div className="max-w-xl">
          <div className="mb-3 flex flex-col gap-0.5">
            <Field label="File name" value={file.name} />
            <Field label="File size" value={formatSize(file.size)} />
            <Field label="Page count" value={String(info.pageCount)} />
            <Field label="PDF version" value={info.version} />
            <Field label="Title" value={info.title} />
            <Field label="Author" value={info.author} />
            <Field label="Subject" value={info.subject} />
            <Field label="Keywords" value={info.keywords} />
            <Field label="Creator" value={info.creator} />
            <Field label="Producer" value={info.producer} />
            <Field label="Creation date" value={info.creationDate} />
            <Field label="Modification date" value={info.modificationDate} />
            <Field label="Encrypted" value={info.encrypted ? "Yes (password required)" : "No"} />
            <Field
              label="Selectable text"
              value={
                info.hasSelectableText === null
                  ? "Unknown (encrypted)"
                  : info.hasSelectableText
                    ? "Yes"
                    : "No (likely scanned)"
              }
            />
            <Field
              label="Page dimensions"
              value={
                info.firstPageSize
                  ? `${info.firstPageSize[0].toFixed(0)} × ${info.firstPageSize[1].toFixed(0)} pt${
                      info.uniformPageSize === false ? " (varies by page)" : ""
                    }`
                  : "Unknown (encrypted)"
              }
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void handleCopy()}>
              <Clipboard aria-hidden="true" size={14} className="mr-1.5" />
              Copy metadata
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleExportJson()}>
              <FileText aria-hidden="true" size={14} className="mr-1.5" />
              Export as JSON
            </Button>
          </div>
          {copyStatus && (
            <p role="status" aria-live="polite" className="mt-2 text-xs text-muted-foreground">
              {copyStatus}
            </p>
          )}
          {exportOutput && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <span>{exportOutput.fileName}</span>
              <IconButton
                label="Reveal in Finder"
                onClick={() => void revealDocumentToolOutput(exportOutput.relativePath)}
              >
                <FolderOpen aria-hidden="true" size={14} />
              </IconButton>
              <Button size="sm" onClick={() => void openDocumentToolOutput(exportOutput.relativePath)}>
                Open
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
