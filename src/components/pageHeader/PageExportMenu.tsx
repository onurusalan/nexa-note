import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { useAttachmentRepository } from "../../app/RepositoryContext";
import { pageToHtml, pageToMarkdown, pageToNexaNoteJson, pageToPlainText } from "../../lib/pageExport/exportBlocks";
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
];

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
 * Page export menu — Markdown, plain text, HTML, and NexaNote JSON.
 * PDF and DOCX export are a documented, deliberate gap for this slice
 * (see docs/PAGE_EXPORT.md "Known Gaps") — both require substantially
 * more machinery (a real layout/print engine, or extending the
 * PDF-to-DOCX OOXML writer to cover headings/lists/tables/images) than
 * the four formats implemented here.
 */
export function PageExportMenu({ title, icon, blocks }: PageExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const attachmentRepository = useAttachmentRepository();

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
    try {
      const stem = sanitizeFileNameStem(title);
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
    } finally {
      setPending(null);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <IconButton label="Export page" onClick={() => setOpen((v) => !v)} active={open}>
        <Download aria-hidden="true" size={16} />
      </IconButton>
      {open && (
        <div
          role="menu"
          aria-label="Export page as"
          className="absolute right-0 top-full z-20 mt-1 w-56 rounded-md border border-border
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
        </div>
      )}
    </div>
  );
}
