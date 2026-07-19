import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";

export type PdfToDocxResult =
  | { status: "converted"; output: DocumentToolOutput }
  | { status: "scannedPdfDetected" };

export async function convertPdfToDocx(
  file: File,
  outputFileName: string,
): Promise<PdfToDocxResult> {
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<PdfToDocxResult>("pdf_to_docx", { bytes, outputFileName });
}

/** `[pagesWithText, totalPages]` — a real, bounded per-page selectable-text density check, shown before conversion. */
export async function scannedPageSummary(file: File): Promise<[number, number]> {
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<[number, number]>("pdf_scanned_page_summary", { bytes });
}
