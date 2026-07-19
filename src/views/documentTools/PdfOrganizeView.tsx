import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  FileCog,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionProgress } from "../../components/documentTools/ConversionProgress";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputActions } from "../../components/documentTools/OutputActions";
import { organizePdfFile } from "../../lib/documentTools/pdfOrganize";
import {
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput, JobState } from "../../lib/documentTools/jobTypes";

interface PdfQuickInfoDto {
  pageCount: number;
  encrypted: boolean;
}

interface PageEntry {
  sourcePage: number;
  rotation: number;
  removed: boolean;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, "") || "output";
}

/** `/document-tools/pdf-organize` — non-destructive reorder/rotate/delete, then export. See docs/PDF_TOOLS.md. */
export function PdfOrganizeView() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PageEntry[]>([]);
  const [encrypted, setEncrypted] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [outputFileName, setOutputFileName] = useState("organized.pdf");
  const [job, setJob] = useState<JobState>({ stage: "idle" });

  async function handleFileSelected(selected: File) {
    setFile(selected);
    setPages([]);
    setInfoError(null);
    setJob({ stage: "validating" });
    try {
      const buffer = await selected.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buffer));
      const info = await invoke<PdfQuickInfoDto>("pdf_quick_info", { bytes });
      setEncrypted(info.encrypted);
      setPages(
        Array.from({ length: info.pageCount }, (_, i) => ({
          sourcePage: i + 1,
          rotation: 0,
          removed: false,
        })),
      );
      setOutputFileName(`${baseName(selected.name)}-organized.pdf`);
      setJob({ stage: "idle" });
    } catch (error) {
      logDevError("PdfOrganizeView.inspect", error);
      setInfoError(mapDocumentToolError(error));
      setJob({ stage: "idle" });
    }
  }

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (selected) void handleFileSelected(selected);
  }

  function move(index: number, direction: -1 | 1) {
    setPages((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function rotate(index: number, delta: number) {
    setPages((prev) =>
      prev.map((p, i) => (i === index ? { ...p, rotation: ((p.rotation + delta) % 360 + 360) % 360 } : p)),
    );
  }

  function toggleRemoved(index: number) {
    setPages((prev) => prev.map((p, i) => (i === index ? { ...p, removed: !p.removed } : p)));
  }

  const remaining = pages.filter((p) => !p.removed);
  const canExport = !!file && !encrypted && remaining.length > 0 && job.stage !== "processing";

  async function handleExport() {
    if (!file) return;
    if (remaining.length === 0) {
      setJob({ stage: "failed", message: "Select at least one page." });
      return;
    }
    setJob({ stage: "processing" });
    try {
      const output = await organizePdfFile(
        file,
        remaining.map((p) => ({ sourcePage: p.sourcePage, rotateBy: p.rotation })),
        outputFileName,
      );
      setJob({ stage: "finalizing" });
      setJob({ stage: "completed", output });
    } catch (error) {
      logDevError("PdfOrganizeView.export", error);
      setJob({ stage: "failed", message: mapDocumentToolError(error) });
    }
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfOrganizeView.open", error);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfOrganizeView.reveal", error);
    }
  }

  function handleStartAnother() {
    setFile(null);
    setPages([]);
    setEncrypted(false);
    setInfoError(null);
    setOutputFileName("organized.pdf");
    setJob({ stage: "idle" });
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">Organize pages</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Reorder, rotate, or remove pages, then export — nothing is applied until you export, and
        your source file is never modified.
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

          {infoError && <ConversionError message={infoError} />}
          {encrypted && (
            <ConversionError message="This PDF is password-protected and can't be organized yet." />
          )}

          {pages.length > 0 && !encrypted && (
            <>
              <ul aria-label="Pages" className="mb-4 flex flex-col gap-1.5">
                {pages.map((p, index) => (
                  <li
                    key={`${p.sourcePage}-${index}`}
                    className={`flex items-center gap-2 rounded-md border border-border p-2 text-sm ${
                      p.removed ? "opacity-40" : ""
                    }`}
                  >
                    <span className="w-16 text-xs text-muted-foreground">
                      Page {p.sourcePage}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {p.rotation !== 0 ? `${p.rotation}°` : ""}
                    </span>
                    <span className="flex-1" />
                    {!p.removed && (
                      <>
                        <IconButton
                          label={`Move page ${p.sourcePage} up`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          <ArrowUp aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          label={`Move page ${p.sourcePage} down`}
                          disabled={index === pages.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <ArrowDown aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          label={`Rotate page ${p.sourcePage} left`}
                          onClick={() => rotate(index, -90)}
                        >
                          <RotateCcw aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          label={`Rotate page ${p.sourcePage} right`}
                          onClick={() => rotate(index, 90)}
                        >
                          <RotateCw aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          label={`Remove page ${p.sourcePage}`}
                          onClick={() => toggleRemoved(index)}
                        >
                          <Trash2 aria-hidden="true" size={14} />
                        </IconButton>
                      </>
                    )}
                    {p.removed && (
                      <IconButton
                        label={`Restore page ${p.sourcePage}`}
                        onClick={() => toggleRemoved(index)}
                      >
                        <Undo2 aria-hidden="true" size={14} />
                      </IconButton>
                    )}
                  </li>
                ))}
              </ul>

              <div className="mb-4 flex items-center gap-2">
                <label htmlFor="organize-output-name" className="text-sm text-foreground">
                  Output file name
                </label>
                <input
                  id="organize-output-name"
                  type="text"
                  value={outputFileName}
                  onChange={(e) => setOutputFileName(e.target.value)}
                  className="w-64 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
                />
              </div>
            </>
          )}

          <Button onClick={() => void handleExport()} disabled={!canExport}>
            <FileCog aria-hidden="true" size={16} className="mr-1.5" />
            Export organized PDF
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
