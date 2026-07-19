import { invoke } from "@tauri-apps/api/core";
import type { WhiteboardRepository } from "../../repositories/whiteboardRepository";
import { resolveAttachmentDisplayUrl } from "../attachmentResolver";
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";

/**
 * Local images pasted/dropped into a whiteboard are persisted through the
 * exact same Rust `import_attachment_from_bytes` command every other
 * NexaNote attachment uses (hash-derived path, content-sniffed
 * validation, size limit, dedup) — invoked directly here rather than via
 * `src/lib/attachments/attachmentService.ts`, since that module's
 * `importAttachmentFile` requires a `pageId` (a whiteboard is not a
 * page). See `src/db/migrations/0008_whiteboard_files.ts` and
 * docs/WHITEBOARD_ARCHITECTURE.md "Local Images".
 */
interface RustAttachmentImportResult {
  kind: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
}

function dataUrlToBytes(dataURL: string): number[] {
  const commaIndex = dataURL.indexOf(",");
  const base64 = commaIndex >= 0 ? dataURL.slice(commaIndex + 1) : dataURL;
  const binary = atob(base64);
  const bytes = new Array<number>(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Stores one Excalidraw file (identified by its own `fileId`) to disk and
 * records the `(whiteboardId, fileId) -> relativePath` mapping. Silently
 * does nothing for a non-image file (Excalidraw only ever puts pasted
 * images in `BinaryFiles`, but the Rust command is the real authority on
 * `kind` — this defers to it rather than trusting the caller's mime type
 * guess).
 */
export async function persistWhiteboardImageFile(
  whiteboardId: string,
  fileId: string,
  dataURL: string,
  repository: WhiteboardRepository,
): Promise<void> {
  const bytes = dataUrlToBytes(dataURL);
  const imported = await invoke<RustAttachmentImportResult>("import_attachment_from_bytes", {
    bytes,
    originalName: null,
  });
  if (imported.kind !== "image" || imported.width == null || imported.height == null) {
    return;
  }
  await repository.saveWhiteboardFile({
    whiteboardId,
    fileId,
    relativePath: imported.relativePath,
    mimeType: imported.mimeType,
    sizeBytes: imported.sizeBytes,
    sha256: imported.sha256,
    width: imported.width,
    height: imported.height,
  });
}

/**
 * Reconstructs Excalidraw's `BinaryFiles` map for `initialData.files` from
 * the persisted `whiteboard_files` rows — resolving each `relative_path`
 * to a real, WebView-loadable asset URL (the same `convertFileSrc`
 * mechanism `ImageBlock.tsx` already uses for page attachments) rather
 * than re-reading and re-encoding the bytes as base64.
 */
export async function loadWhiteboardFiles(
  whiteboardId: string,
  repository: WhiteboardRepository,
): Promise<BinaryFiles> {
  const rows = await repository.listWhiteboardFiles(whiteboardId);
  const files: BinaryFiles = {};
  for (const row of rows) {
    const url = await resolveAttachmentDisplayUrl(row.relativePath);
    const file: BinaryFileData = {
      id: row.fileId as BinaryFileData["id"],
      dataURL: url as BinaryFileData["dataURL"],
      mimeType: row.mimeType as BinaryFileData["mimeType"],
      created: new Date(row.createdAt).getTime(),
    };
    files[row.fileId] = file;
  }
  return files;
}
