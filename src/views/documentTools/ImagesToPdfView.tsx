import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Images, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionProgress } from "../../components/documentTools/ConversionProgress";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputActions } from "../../components/documentTools/OutputActions";
import {
  imagesToPdf,
  type FitOption,
  type OrientationOption,
  type PageSizeOption,
  type QualityOption,
} from "../../lib/documentTools/imagesToPdf";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput, JobState } from "../../lib/documentTools/jobTypes";

interface SelectedImage {
  id: string;
  file: File;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** `/document-tools/images-to-pdf` — combine JPEG/PNG/WebP images into a single PDF. See docs/PDF_TOOLS.md. */
export function ImagesToPdfView() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeOption>("auto");
  const [orientation, setOrientation] = useState<OrientationOption>("auto");
  const [fit, setFit] = useState<FitOption>("contain");
  const [quality, setQuality] = useState<QualityOption>("lossless");
  const [outputFileName, setOutputFileName] = useState("images.pdf");
  const [job, setJob] = useState<JobState>({ stage: "idle" });

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length > 0) {
      setImages((prev) => [
        ...prev,
        ...selected.map((file) => ({ id: crypto.randomUUID(), file })),
      ]);
    }
  }

  function handleRemove(id: string) {
    setImages((prev) => prev.filter((img) => img.id !== id));
  }

  function handleMove(id: string, direction: -1 | 1) {
    setImages((prev) => {
      const index = prev.findIndex((img) => img.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  const canConvert = images.length > 0 && job.stage !== "processing";

  async function handleConvert() {
    if (images.length === 0) return;
    setJob({ stage: "processing" });
    try {
      const output = await imagesToPdf(
        images.map((i) => i.file),
        { pageSize, orientation, fit, quality },
        outputFileName,
      );
      setJob({ stage: "finalizing" });
      setJob({ stage: "completed", output });
    } catch (error) {
      logDevError("ImagesToPdfView.convert", error);
      setJob({ stage: "failed", message: mapDocumentToolError(error) });
    }
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("ImagesToPdfView.open", error);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("ImagesToPdfView.reveal", error);
    }
  }

  function handleStartAnother() {
    setImages([]);
    setOutputFileName("images.pdf");
    setJob({ stage: "idle" });
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">Images to PDF</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Combine JPEG, PNG, or WebP images into a single PDF, one image per page.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        style={{ display: "none" }}
        onChange={handleFileInputChange}
      />

      {job.stage !== "completed" && (
        <>
          <div className="mb-4">
            <Button onClick={() => inputRef.current?.click()}>
              {images.length === 0 ? "Select images…" : "Add more images…"}
            </Button>
          </div>

          {images.length > 0 && (
            <ul aria-label="Selected images" className="mb-4 flex flex-col gap-2">
              {images.map((img, index) => (
                <li
                  key={img.id}
                  className="flex items-center gap-3 rounded-md border border-border p-2.5 text-sm"
                >
                  <span className="w-5 text-center text-xs text-muted-foreground">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {img.file.name}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatSize(img.file.size)}</span>
                  <IconButton
                    label={`Move ${img.file.name} up`}
                    disabled={index === 0}
                    onClick={() => handleMove(img.id, -1)}
                  >
                    <ArrowUp aria-hidden="true" size={14} />
                  </IconButton>
                  <IconButton
                    label={`Move ${img.file.name} down`}
                    disabled={index === images.length - 1}
                    onClick={() => handleMove(img.id, 1)}
                  >
                    <ArrowDown aria-hidden="true" size={14} />
                  </IconButton>
                  <IconButton label={`Remove ${img.file.name}`} onClick={() => handleRemove(img.id)}>
                    <Trash2 aria-hidden="true" size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}

          {images.length > 0 && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="flex flex-col gap-1 text-xs text-foreground">
                Page size
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as PageSizeOption)}
                  className="rounded border border-border bg-background px-2 py-1 text-sm"
                >
                  <option value="auto">Auto (from image)</option>
                  <option value="a4">A4</option>
                  <option value="letter">Letter</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-foreground">
                Orientation
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as OrientationOption)}
                  className="rounded border border-border bg-background px-2 py-1 text-sm"
                >
                  <option value="auto">Auto</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-foreground">
                Fit
                <select
                  value={fit}
                  onChange={(e) => setFit(e.target.value as FitOption)}
                  className="rounded border border-border bg-background px-2 py-1 text-sm"
                >
                  <option value="contain">Contain</option>
                  <option value="fill">Fill</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-foreground">
                Quality
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as QualityOption)}
                  className="rounded border border-border bg-background px-2 py-1 text-sm"
                >
                  <option value="lossless">Lossless</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
            </div>
          )}

          {images.length > 0 && (
            <div className="mb-4 flex items-center gap-2">
              <label htmlFor="images-to-pdf-output-name" className="text-sm text-foreground">
                Output file name
              </label>
              <input
                id="images-to-pdf-output-name"
                type="text"
                value={outputFileName}
                onChange={(e) => setOutputFileName(e.target.value)}
                className="w-56 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
              />
            </div>
          )}

          <Button onClick={() => void handleConvert()} disabled={!canConvert}>
            <Images aria-hidden="true" size={16} className="mr-1.5" />
            Create PDF
          </Button>
        </>
      )}

      <div className="mt-4 flex flex-col gap-3">
        <ConversionProgress stage={job.stage} />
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
