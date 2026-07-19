import { invoke } from "@tauri-apps/api/core";
import type { DocumentToolOutput } from "./jobTypes";

export type PageSizeOption = "auto" | "a4" | "letter";
export type OrientationOption = "auto" | "portrait" | "landscape";
export type FitOption = "contain" | "fill";
export type QualityOption = "lossless" | "high" | "medium" | "low";

export interface ImagesToPdfOptions {
  pageSize: PageSizeOption;
  orientation: OrientationOption;
  fit: FitOption;
  quality: QualityOption;
}

/** Combines images (one per page, in the given order) into a single PDF via the Rust `images_to_pdf` command. */
export async function imagesToPdf(
  files: File[],
  options: ImagesToPdfOptions,
  outputFileName: string,
): Promise<DocumentToolOutput> {
  const images = await Promise.all(
    files.map(async (file) => Array.from(new Uint8Array(await file.arrayBuffer()))),
  );
  return invoke<DocumentToolOutput>("images_to_pdf", { images, options, outputFileName });
}
