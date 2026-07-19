import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";
import type { PdfDrawOp } from "../pageExport/pdfDrawPlan";

/**
 * Renders the same draw plan `pageToPdf` consumes
 * (`buildPdfDrawPlan` — genuinely format-agnostic) into a real,
 * editable `.docx` via the Rust `page_to_docx` command — bytes out,
 * written server-side to `document_tools_output`, same convention
 * every other Document Tools command uses. See
 * `src-tauri/src/document_tools/page_to_docx.rs` and
 * docs/PAGE_TO_DOCX_EXPORT.md.
 */
export async function pageToDocx(
  title: string,
  ops: PdfDrawOp[],
  outputFileName: string,
): Promise<DocumentToolOutput> {
  return invoke<DocumentToolOutput>("page_to_docx", { title, ops, outputFileName });
}
