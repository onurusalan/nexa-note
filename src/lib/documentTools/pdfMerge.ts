import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";

const MAX_TOTAL_INPUT_BYTES = 400 * 1024 * 1024;

export class PdfMergeInputError extends Error {}

async function fileToBytes(file: File): Promise<number[]> {
  const buffer = await file.arrayBuffer();
  return Array.from(new Uint8Array(buffer));
}

/**
 * Merges 2+ PDFs (in the given order) into one, via the Rust `pdf_merge`
 * command — bytes in, bytes out (written server-side to
 * `document_tools_output`, never a caller-supplied path). See
 * `src-tauri/src/document_tools/merge.rs`.
 */
export async function mergePdfFiles(
  files: File[],
  outputFileName: string,
): Promise<DocumentToolOutput> {
  if (files.length < 2) {
    throw new PdfMergeInputError("Select at least two PDFs to merge.");
  }
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes > MAX_TOTAL_INPUT_BYTES) {
    throw new PdfMergeInputError("These files together are too large to process at once.");
  }
  const inputs = await Promise.all(files.map(fileToBytes));
  return invoke<DocumentToolOutput>("pdf_merge", { inputs, outputFileName });
}

export async function revealDocumentToolOutput(relativePath: string): Promise<void> {
  await invoke("reveal_document_tool_output", { relativePath });
}

export async function openDocumentToolOutput(relativePath: string): Promise<void> {
  await invoke("open_document_tool_output", { relativePath });
}
