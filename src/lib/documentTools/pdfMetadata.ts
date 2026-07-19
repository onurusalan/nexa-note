import { invoke } from "@tauri-apps/api/core";

export interface PdfInfo {
  pageCount: number;
  version: string;
  title: string | null;
  author: string | null;
  subject: string | null;
  keywords: string | null;
  creator: string | null;
  producer: string | null;
  creationDate: string | null;
  modificationDate: string | null;
  encrypted: boolean;
  hasSelectableText: boolean | null;
  firstPageSize: [number, number] | null;
  uniformPageSize: boolean | null;
}

export async function inspectPdfFile(file: File): Promise<PdfInfo> {
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<PdfInfo>("pdf_inspect", { bytes });
}

/** A safe, filesystem-free JSON export of the inspected metadata (no absolute paths, ever). */
export function metadataToJson(fileName: string, sizeBytes: number, info: PdfInfo): string {
  return JSON.stringify({ fileName, sizeBytes, ...info }, null, 2);
}
