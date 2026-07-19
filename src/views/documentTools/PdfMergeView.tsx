import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown, ArrowLeft, ArrowUp, Combine, Lock, Trash2 } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { ConversionProgress } from "../../components/documentTools/ConversionProgress";
import { ConversionError } from "../../components/documentTools/ConversionError";
import { OutputActions } from "../../components/documentTools/OutputActions";
import {
  mergePdfFiles,
  openDocumentToolOutput,
  revealDocumentToolOutput,
} from "../../lib/documentTools/pdfMerge";
import { mapDocumentToolError } from "../../lib/documentTools/documentToolsErrors";
import { logDevError } from "../../lib/errorMessages";
import type { DocumentToolOutput, JobState } from "../../lib/documentTools/jobTypes";

interface SelectedFile {
  id: string;
  file: File;
  pageCount: number | null;
  encrypted: boolean | null;
  infoError: string | null;
}

interface PdfQuickInfoDto {
  pageCount: number;
  encrypted: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * `/document-tools/pdf-merge` — the first complete Document Tools
 * vertical slice. See `src-tauri/src/document_tools/merge.rs` and
 * docs/PDF_TOOLS.md.
 */
export function PdfMergeView() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [outputFileName, setOutputFileName] = useState("merged.pdf");
  const [job, setJob] = useState<JobState>({ stage: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);

  async function inspectAndAdd(newFiles: File[]) {
    setJob({ stage: "validating" });
    const added: SelectedFile[] = await Promise.all(
      newFiles.map(async (file) => {
        const id = `${file.name}-${file.size}-${crypto.randomUUID()}`;
        try {
          const buffer = await file.arrayBuffer();
          const bytes = Array.from(new Uint8Array(buffer));
          const info = await invoke<PdfQuickInfoDto>("pdf_quick_info", { bytes });
          return { id, file, pageCount: info.pageCount, encrypted: info.encrypted, infoError: null };
        } catch (error) {
          logDevError("PdfMergeView.inspect", error);
          return {
            id,
            file,
            pageCount: null,
            encrypted: null,
            infoError: mapDocumentToolError(error),
          };
        }
      }),
    );
    setFiles((prev) => [...prev, ...added]);
    setJob({ stage: "idle" });
  }

  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selected.length > 0) void inspectAndAdd(selected);
  }

  function handleRemove(id: string) {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }

  function handleMove(id: string, direction: -1 | 1) {
    setFiles((prev) => {
      const index = prev.findIndex((f) => f.id === id);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  }

  const encryptedCount = files.filter((f) => f.encrypted).length;
  const canMerge = files.length >= 2 && encryptedCount === 0 && job.stage !== "processing";

  async function handleMerge() {
    setJob({ stage: "preparing" });
    try {
      setJob({ stage: "processing" });
      const output = await mergePdfFiles(
        files.map((f) => f.file),
        outputFileName,
      );
      setJob({ stage: "finalizing" });
      setJob({ stage: "completed", output });
    } catch (error) {
      logDevError("PdfMergeView.merge", error);
      setJob({ stage: "failed", message: mapDocumentToolError(error) });
    }
  }

  async function handleOpen(output: DocumentToolOutput) {
    try {
      await openDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfMergeView.open", error);
    }
  }

  async function handleReveal(output: DocumentToolOutput) {
    try {
      await revealDocumentToolOutput(output.relativePath);
    } catch (error) {
      logDevError("PdfMergeView.reveal", error);
    }
  }

  function handleStartAnother() {
    setFiles([]);
    setOutputFileName("merged.pdf");
    setJob({ stage: "idle" });
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <div className="mb-4 flex items-center gap-2">
        <IconButton label="Back to Document Tools" onClick={() => navigate("/document-tools")}>
          <ArrowLeft aria-hidden="true" size={16} />
        </IconButton>
        <h1 className="text-2xl font-semibold text-foreground">Merge PDFs</h1>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Combine two or more PDFs into one, in the order you choose. Your source files are never
        modified.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        style={{ display: "none" }}
        onChange={handleFileInputChange}
      />

      {job.stage !== "completed" && (
        <>
          <div className="mb-4 flex gap-2">
            <Button onClick={() => inputRef.current?.click()}>
              {files.length === 0 ? "Select PDFs…" : "Add more PDFs…"}
            </Button>
          </div>

          {files.length > 0 && (
            <ul aria-label="Selected PDFs" className="mb-4 flex flex-col gap-2">
              {files.map((f, index) => (
                <li
                  key={f.id}
                  className="flex items-center gap-3 rounded-md border border-border p-2.5 text-sm"
                >
                  <span className="w-5 text-center text-xs text-muted-foreground">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{f.file.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatSize(f.file.size)}
                      {f.pageCount !== null && ` · ${f.pageCount} page${f.pageCount === 1 ? "" : "s"}`}
                      {f.encrypted && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-destructive">
                          <Lock aria-hidden="true" size={11} /> Password-protected
                        </span>
                      )}
                      {f.infoError && <span className="ml-1 text-destructive">{f.infoError}</span>}
                    </div>
                  </div>
                  <IconButton
                    label={`Move ${f.file.name} up`}
                    disabled={index === 0}
                    onClick={() => handleMove(f.id, -1)}
                  >
                    <ArrowUp aria-hidden="true" size={14} />
                  </IconButton>
                  <IconButton
                    label={`Move ${f.file.name} down`}
                    disabled={index === files.length - 1}
                    onClick={() => handleMove(f.id, 1)}
                  >
                    <ArrowDown aria-hidden="true" size={14} />
                  </IconButton>
                  <IconButton label={`Remove ${f.file.name}`} onClick={() => handleRemove(f.id)}>
                    <Trash2 aria-hidden="true" size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}

          {encryptedCount > 0 && (
            <ConversionError message="One or more selected PDFs are password-protected and can't be merged yet. Remove them to continue." />
          )}

          {files.length > 0 && (
            <div className="mb-4 flex items-center gap-2">
              <label htmlFor="merge-output-name" className="text-sm text-foreground">
                Output file name
              </label>
              <input
                id="merge-output-name"
                type="text"
                value={outputFileName}
                onChange={(e) => setOutputFileName(e.target.value)}
                className="w-56 rounded border border-border bg-background px-2 py-1 text-sm text-foreground outline-none focus:border-accent"
              />
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button onClick={() => void handleMerge()} disabled={!canMerge}>
              <Combine aria-hidden="true" size={16} className="mr-1.5" />
              Merge PDFs
            </Button>
          </div>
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
