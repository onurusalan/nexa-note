import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";

export interface OrganizePageInput {
  sourcePage: number;
  rotateBy: number;
}

/** Reorders/rotates/deletes pages in one PDF via the Rust `pdf_organize` command — the source file is never modified. */
export async function organizePdfFile(
  file: File,
  pages: OrganizePageInput[],
  outputFileName: string,
): Promise<DocumentToolOutput> {
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<DocumentToolOutput>("pdf_organize", { bytes, pages, outputFileName });
}
