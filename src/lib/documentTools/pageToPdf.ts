import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";
import type { PdfDrawOp } from "../pageExport/pdfDrawPlan";

export type PdfPageSizeOption = "a4" | "letter";

/**
 * Renders an already-built draw plan (`buildPdfDrawPlan`) into a real
 * PDF via the Rust `page_to_pdf` command — bytes out, written
 * server-side to `document_tools_output`, same convention every other
 * Document Tools command uses. See
 * `src-tauri/src/document_tools/page_to_pdf.rs` and
 * docs/PAGE_TO_PDF_EXPORT.md.
 */
export async function pageToPdf(
  title: string,
  ops: PdfDrawOp[],
  pageSize: PdfPageSizeOption,
  outputFileName: string,
): Promise<DocumentToolOutput> {
  return invoke<DocumentToolOutput>("page_to_pdf", {
    title,
    ops,
    options: { pageSize },
    outputFileName,
  });
}
