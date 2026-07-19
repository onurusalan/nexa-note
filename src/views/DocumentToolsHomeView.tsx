import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Combine,
  FileCog,
  FileImage,
  FileText,
  Images,
  Scissors,
} from "lucide-react";
import { ToolCard } from "../components/documentTools/ToolCard";
import {
  checkLibreOfficeAvailability,
  libreOfficeStatusLabel,
  type LibreOfficeInfo,
} from "../lib/documentTools/libreoffice";
import { logDevError } from "../lib/errorMessages";

/**
 * `/document-tools` — a first-class NexaNote workspace section, not a
 * Settings sub-page. Each card either opens a real, working tool, or —
 * for work not yet built this session — an honestly-labeled "Coming
 * soon" card (never a disabled button implying a feature that silently
 * does nothing). See docs/DOCUMENT_TOOLS_ARCHITECTURE.md.
 */
export function DocumentToolsHomeView() {
  const navigate = useNavigate();
  const [libreOffice, setLibreOffice] = useState<LibreOfficeInfo | "checking">("checking");

  useEffect(() => {
    let cancelled = false;
    checkLibreOfficeAvailability(true)
      .then((info) => {
        if (!cancelled) setLibreOffice(info);
      })
      .catch((error: unknown) => {
        logDevError("DocumentToolsHomeView.libreoffice", error);
        if (!cancelled) setLibreOffice({ status: "unavailable", version: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-8 py-6">
      <h1 className="mb-1 text-2xl font-semibold text-foreground">Document Tools</h1>
      <p className="mb-6 text-xs text-muted-foreground">
        Local PDF utilities and document conversion — fully offline, nothing ever leaves this
        device.
      </p>

      <section className="mb-8">
        <h2 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          PDF Tools
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ToolCard
            icon={<Combine aria-hidden="true" size={18} />}
            title="Merge PDFs"
            description="Combine two or more PDFs into one, in any order."
            available
            onClick={() => navigate("/document-tools/pdf-merge")}
          />
          <ToolCard
            icon={<Scissors aria-hidden="true" size={18} />}
            title="Split PDF"
            description="Extract pages or split a PDF into several files."
            available
            onClick={() => navigate("/document-tools/pdf-split")}
          />
          <ToolCard
            icon={<FileCog aria-hidden="true" size={18} />}
            title="Organize pages"
            description="Reorder, rotate, or remove pages before exporting."
            available
            onClick={() => navigate("/document-tools/pdf-organize")}
          />
          <ToolCard
            icon={<Images aria-hidden="true" size={18} />}
            title="Images to PDF"
            description="Combine JPEG/PNG images into a single PDF."
            available
            onClick={() => navigate("/document-tools/images-to-pdf")}
          />
          <ToolCard
            icon={<FileImage aria-hidden="true" size={18} />}
            title="PDF to Images"
            description="Export each page as a PNG or JPEG image."
            available
            onClick={() => navigate("/document-tools/pdf-to-images")}
          />
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="PDF metadata"
            description="Inspect a PDF's title, author, page count, and more."
            available
            onClick={() => navigate("/document-tools/pdf-metadata")}
          />
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="PDF to DOCX"
            description="Text-focused editable DOCX — not pixel-perfect conversion."
            available
            onClick={() => navigate("/document-tools/pdf-to-docx")}
          />
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Office Conversion
        </h2>
        <p className="mb-3 text-xs text-muted-foreground" role="status" aria-live="polite">
          {libreOffice === "checking"
            ? "Checking for a local LibreOffice install…"
            : libreOfficeStatusLabel(libreOffice)}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="DOC to PDF"
            description="Convert legacy Word documents to PDF locally."
            available={false}
          />
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="DOCX to PDF"
            description="Convert Word documents to PDF locally."
            available={false}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          NexaNote Export
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="Page to PDF"
            description="Export a page as a printable PDF."
            available={false}
          />
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="Page to DOCX"
            description="Export a page as an editable Word document."
            available={false}
          />
          <ToolCard
            icon={<FileText aria-hidden="true" size={18} />}
            title="Page to Markdown"
            description="Export a page as portable Markdown."
            available={false}
          />
        </div>
      </section>
    </div>
  );
}
