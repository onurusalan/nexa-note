import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { Button } from "../ui/Button";
import { useAttachmentRepository, useWhiteboardRepository } from "../../app/RepositoryContext";
import { pageToHtml, pageToMarkdown, pageToNexaNoteJson, pageToPlainText } from "../../lib/pageExport/exportBlocks";
import { buildPdfDrawPlan } from "../../lib/pageExport/pdfDrawPlan";
import { pageToPdf } from "../../lib/documentTools/pageToPdf";
import { pageToDocx } from "../../lib/documentTools/pageToDocx";
import { openDocumentToolOutput, revealDocumentToolOutput } from "../../lib/documentTools/pdfMerge";
import type { DocumentToolOutput } from "../../lib/documentTools/jobTypes";
import type { EditorBlock } from "../../domain/pageContent";

export interface PageExportMenuProps {
  title: string;
  icon: string | null;
  blocks: EditorBlock[];
}

interface ExportFormat {
  id: string;
  label: string;
  extension: string;
  mimeType: string;
}

const FORMATS: ExportFormat[] = [
  { id: "markdown", label: "Markdown (.md)", extension: "md", mimeType: "text/markdown" },
  { id: "plainText", label: "Plain text (.txt)", extension: "txt", mimeType: "text/plain" },
  { id: "html", label: "HTML (.html)", extension: "html", mimeType: "text/html" },
  { id: "nexanoteJson", label: "NexaNote JSON (.json)", extension: "json", mimeType: "application/json" },
  { id: "pdf", label: "PDF (.pdf)", extension: "pdf", mimeType: "application/pdf" },
  { id: "docx", label: "Word (.docx)", extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
];

const SERVER_GENERATED_FORMAT_IDS = new Set(["pdf", "docx"]);

/**
 * A zero-Tauri-capability download, exactly like
 * `src/lib/whiteboard/whiteboardExportImport.ts`'s `triggerDownload` — a
 * plain `<a download>` click against a Blob object URL, revoked shortly
 * after. No `dialog`/`fs` Tauri permission is needed for page export.
 */
function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function sanitizeFileNameStem(title: string): string {
  const trimmed = title.trim() || "Untitled";
  return trimmed.replace(/[/\\:*?"<>|]/g, "-").slice(0, 200);
}

/**
 * Page export menu — Markdown, plain text, HTML, NexaNote JSON, PDF,
 * and Word (.docx). PDF and DOCX are both generated server-side from
 * the same format-agnostic draw plan (`buildPdfDrawPlan` — real
 * `lopdf` PDF layout, see docs/PAGE_TO_PDF_EXPORT.md; a hand-built
 * OOXML `.docx` writer, see docs/PAGE_TO_DOCX_EXPORT.md) and written
 * to the same `document_tools_output` sandbox every Document Tools
 * command uses, so both are offered via Open/Reveal rather than a
 * browser download like the other three formats.
 */
export function PageExportMenu({ title, icon, blocks }: PageExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [jobOutput, setJobOutput] = useState<DocumentToolOutput | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const attachmentRepository = useAttachmentRepository();
  const whiteboardRepository = useWhiteboardRepository();

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function handleExport(format: ExportFormat) {
    setPending(format.id);
    setJobError(null);
    try {
      const stem = sanitizeFileNameStem(title);
      if (format.id === "pdf" || format.id === "docx") {
        const ops = await buildPdfDrawPlan(blocks, attachmentRepository, whiteboardRepository);
        const output =
          format.id === "pdf"
            ? await pageToPdf(title, ops, "a4", `${stem}.pdf`)
            : await pageToDocx(title, ops, `${stem}.docx`);
        setJobOutput(output);
        return;
      }
      let content: string;
      switch (format.id) {
        case "markdown":
          content = await pageToMarkdown(title, blocks, attachmentRepository);
          break;
        case "plainText":
          content = pageToPlainText(title, blocks);
          break;
        case "html":
          content = await pageToHtml(title, blocks, attachmentRepository);
          break;
        case "nexanoteJson":
          content = JSON.stringify(await pageToNexaNoteJson(title, icon, blocks, attachmentRepository), null, 2);
          break;
        default:
          return;
      }
      triggerDownload(new Blob([content], { type: format.mimeType }), `${stem}.${format.extension}`);
      setOpen(false);
    } catch (error) {
      if (SERVER_GENERATED_FORMAT_IDS.has(format.id)) {
        setJobError(error instanceof Error ? error.message : `Could not generate the ${format.label}.`);
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <IconButton
        label="Export page"
        onClick={() => {
          setOpen((v) => !v);
          setJobOutput(null);
          setJobError(null);
        }}
        active={open}
      >
        <Download aria-hidden="true" size={16} />
      </IconButton>
      {open && (
        <div
          role="menu"
          aria-label="Export page as"
          className="absolute right-0 top-full z-20 mt-1 w-64 rounded-md border border-border
            bg-popover py-1 shadow-md"
        >
          {FORMATS.map((format) => (
            <button
              key={format.id}
              role="menuitem"
              type="button"
              disabled={pending !== null}
              onClick={() => void handleExport(format)}
              className="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm
                text-popover-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
            >
              <span>{format.label}</span>
              {pending === format.id && <span className="text-xs text-muted-foreground">Exporting…</span>}
            </button>
          ))}
          {jobError && (
            <p role="alert" className="border-t border-border px-3 py-2 text-xs text-destructive">
              {jobError}
            </p>
          )}
          {jobOutput && (
            <div className="flex flex-col gap-1.5 border-t border-border px-3 py-2">
              <p className="truncate text-xs text-foreground">{jobOutput.fileName}</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void openDocumentToolOutput(jobOutput.relativePath)}
                >
                  Open
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void revealDocumentToolOutput(jobOutput.relativePath)}
                >
                  Reveal in Finder
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
