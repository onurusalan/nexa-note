import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";

export interface SplitRangeInput {
  fileStem: string;
  pages: number[];
}

/**
 * Splits/extracts pages from a single PDF into one or more output files
 * via the Rust `pdf_split` command. Each entry in `ranges` becomes its
 * own output file containing exactly those (ordered) 1-indexed pages —
 * this one primitive covers "every page separate" (N single-page
 * ranges), "custom ranges" (one range per user-entered expression), and
 * "combine selected pages into one file" (a single range with several
 * page numbers).
 */
export async function splitPdfFile(
  file: File,
  ranges: SplitRangeInput[],
): Promise<DocumentToolOutput[]> {
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<DocumentToolOutput[]>("pdf_split", { bytes, ranges });
}
