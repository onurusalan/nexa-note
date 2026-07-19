/**
 * Test-only simulation of `window.__TAURI_INTERNALS__` (added Phase 2C1,
 * generalized Phase B), used exclusively by the Playwright browser
 * fixture — the real app never imports this file. Real Tauri IPC does not
 * exist in a plain browser (Playwright drives WebKit directly, not a
 * Tauri window — see docs/TESTING_STRATEGY.md "Browser-Level Test
 * Strategy"), so this provides a minimal, behavior-matching stand-in for
 * exactly the calls NexaNote's attachment code makes (`@tauri-apps/api/path`'s
 * `appDataDir`/`join`, `@tauri-apps/api/core`'s `invoke`/`convertFileSrc`),
 * implemented with real Web APIs (`crypto.subtle.digest` for SHA-256, an
 * `Image` element for real dimension decoding) so it exercises the same
 * validation *logic* as `src-tauri/src/attachments.rs` — real content
 * sniffing, real hashing, dimension/signature checks — without a Rust
 * process.
 */

const MOCK_APP_DATA_DIR = "/mock/app-data";
const blobUrlsByRelativePath = new Map<string, string>();
const attachmentsById = new Map<string, { relativePath: string }>();
const documentToolOutputs = new Map<string, { fileName: string; sizeBytes: number }>();

function sniffImageMimeType(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function isPdfSignature(bytes: Uint8Array): boolean {
  const prefix = "%PDF-";
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix.charCodeAt(i)) return false;
  }
  return true;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function decodeImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(blob);
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("invalid_image"));
    };
    img.src = objectUrl;
  });
}

const MAX_IMAGE_SIZE_BYTES = 25 * 1024 * 1024;
const MAX_PDF_SIZE_BYTES = 150 * 1024 * 1024;
const MAX_GENERIC_FILE_SIZE_BYTES = 100 * 1024 * 1024;
const MAX_AUDIO_SIZE_BYTES = 500 * 1024 * 1024;

interface AudioSniffResult {
  mimeType: string;
  ext: string;
  audioCodec: string | null;
  sampleRateHz: number | null;
  channelCount: number | null;
  durationMs: number | null;
}

/** Mirrors `store_audio` in `src-tauri/src/attachments.rs`: RIFF/WAVE signature (with an exact WAV `fmt ` chunk parse for metadata) or an MP4/M4A `ftyp` box at byte offset 4. */
function sniffAudio(bytes: Uint8Array): AudioSniffResult | null {
  const ascii = (start: number, len: number) =>
    bytes.length >= start + len
      ? String.fromCharCode(...Array.from(bytes.slice(start, start + len)))
      : "";

  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") {
    let sampleRateHz: number | null = null;
    let channelCount: number | null = null;
    let durationMs: number | null = null;
    let byteRate: number | null = null;
    let dataSize: number | null = null;
    let offset = 12;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (offset + 8 <= bytes.length) {
      const chunkId = ascii(offset, 4);
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === "fmt " && offset + 8 + 16 <= bytes.length) {
        channelCount = view.getUint16(offset + 10, true);
        sampleRateHz = view.getUint32(offset + 12, true);
        byteRate = view.getUint32(offset + 16, true);
      } else if (chunkId === "data") {
        dataSize = chunkSize;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    if (byteRate && byteRate > 0 && dataSize !== null) {
      durationMs = Math.round((dataSize / byteRate) * 1000);
    }
    return {
      mimeType: "audio/wav",
      ext: "wav",
      audioCodec: "pcm",
      sampleRateHz,
      channelCount,
      durationMs,
    };
  }

  if (ascii(4, 4) === "ftyp") {
    return {
      mimeType: "audio/mp4",
      ext: "m4a",
      audioCodec: null,
      sampleRateHz: null,
      channelCount: null,
      durationMs: null,
    };
  }

  return null;
}

const GENERIC_TEXT_EXTENSIONS: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
};

function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

async function finalizeBytes(
  bytes: Uint8Array,
  kindDir: "images" | "pdf" | "files" | "audio",
  ext: string,
  mimeType: string,
): Promise<string> {
  const hash = await sha256Hex(bytes);
  const relativePath = `attachments/${kindDir}/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash}.${ext}`;
  // Mirrors the real Rust command's dedup behavior: identical bytes reuse
  // the existing stored file rather than being written again.
  if (!blobUrlsByRelativePath.has(relativePath)) {
    blobUrlsByRelativePath.set(relativePath, URL.createObjectURL(new Blob([bytes], { type: mimeType })));
  }
  return relativePath;
}

async function importAttachmentFromBytes(args: {
  bytes: number[];
  originalName?: string | null;
}): Promise<unknown> {
  const bytes = new Uint8Array(args.bytes);
  if (bytes.length === 0) throw "invalid_file";

  // Image branch — real magic-byte sniff + real decode, mirroring
  // `store_image` in `src-tauri/src/attachments.rs`.
  const imageMimeType = sniffImageMimeType(bytes);
  if (imageMimeType) {
    if (bytes.length > MAX_IMAGE_SIZE_BYTES) throw "image_too_large";
    const blob = new Blob([bytes], { type: imageMimeType });
    let dims: { width: number; height: number };
    try {
      dims = await decodeImageDimensions(blob);
    } catch {
      throw "invalid_image";
    }
    const ext = imageMimeType === "image/jpeg" ? "jpg" : imageMimeType.split("/")[1];
    const relativePath = await finalizeBytes(bytes, "images", ext, imageMimeType);
    const hash = await sha256Hex(bytes);
    return {
      kind: "image",
      relativePath,
      mimeType: imageMimeType,
      sizeBytes: bytes.length,
      sha256: hash,
      width: dims.width,
      height: dims.height,
      durationMs: null,
      audioCodec: null,
      sampleRateHz: null,
      channelCount: null,
      originalName: args.originalName ?? null,
    };
  }

  // PDF branch — signature + size only, mirroring `store_pdf`.
  if (isPdfSignature(bytes)) {
    if (bytes.length > MAX_PDF_SIZE_BYTES) throw "pdf_too_large";
    const relativePath = await finalizeBytes(bytes, "pdf", "pdf", "application/pdf");
    const hash = await sha256Hex(bytes);
    return {
      kind: "pdf",
      relativePath,
      mimeType: "application/pdf",
      sizeBytes: bytes.length,
      sha256: hash,
      width: null,
      height: null,
      durationMs: null,
      audioCodec: null,
      sampleRateHz: null,
      channelCount: null,
      originalName: args.originalName ?? null,
    };
  }

  // Audio branch — RIFF/WAVE and MP4/M4A (`ftyp` box) signature checks,
  // mirroring `store_audio` in `src-tauri/src/attachments.rs`. WAV
  // duration/sample-rate/channel-count are read straight out of the
  // standard 44-byte `fmt ` header, the same fields Rust computes; M4A's
  // container isn't parsed here (or in Rust) so those stay `null`.
  const audioSniff = sniffAudio(bytes);
  if (audioSniff) {
    if (bytes.length > MAX_AUDIO_SIZE_BYTES) throw "audio_too_large";
    const relativePath = await finalizeBytes(bytes, "audio", audioSniff.ext, audioSniff.mimeType);
    const hash = await sha256Hex(bytes);
    return {
      kind: "audio",
      relativePath,
      mimeType: audioSniff.mimeType,
      sizeBytes: bytes.length,
      sha256: hash,
      width: null,
      height: null,
      durationMs: audioSniff.durationMs,
      audioCodec: audioSniff.audioCodec,
      sampleRateHz: audioSniff.sampleRateHz,
      channelCount: audioSniff.channelCount,
      originalName: args.originalName ?? null,
    };
  }

  // Generic-file branch — extension + text-decodability, mirroring
  // `store_generic_file`'s text-format path (ZIP-based formats are not
  // simulated here; no fixture in this suite needs them).
  if (bytes.length > MAX_GENERIC_FILE_SIZE_BYTES) throw "file_too_large";
  const ext = (args.originalName ?? "").split(".").pop()?.toLowerCase();
  const mimeType = ext ? GENERIC_TEXT_EXTENSIONS[ext] : undefined;
  if (!mimeType || !looksLikeText(bytes)) throw "unsupported_file_type";
  const relativePath = await finalizeBytes(bytes, "files", ext!, mimeType);
  const hash = await sha256Hex(bytes);
  return {
    kind: "generic_file",
    relativePath,
    mimeType,
    sizeBytes: bytes.length,
    sha256: hash,
    width: null,
    height: null,
    durationMs: null,
    audioCodec: null,
    sampleRateHz: null,
    channelCount: null,
    originalName: args.originalName ?? null,
  };
}

/** Registers a just-created attachment's relative path against a synthetic id, so `reveal_attachment_in_finder`/`open_attachment_external` (UUID-only, Phase B) can be simulated without a real database lookup. Called by `inMemoryAttachmentRepository.ts` after every `createAttachment`. */
export function registerFakeAttachmentPath(id: string, relativePath: string): void {
  attachmentsById.set(id, { relativePath });
}

/**
 * `document_tools` mocks (Document Tools / PDF Merge slice). Real content
 * checks against the same simple, hand-built fixture PDFs
 * (`e2e/fixtures/*.pdf`) the rest of the suite already uses — counts
 * `/Type /Page` object markers (excluding `/Type /Pages`) for a real page
 * count, and a real `%PDF-` signature/`/Encrypt` check — without needing
 * a real `lopdf` parse, mirroring the accuracy-vs-effort trade-off the
 * rest of this file already makes for image/audio sniffing.
 */
function assertPdfSignature(bytes: Uint8Array): void {
  if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
    throw "invalid_pdf";
  }
}

function countPdfPages(bytes: Uint8Array): number {
  const text = new TextDecoder("latin1").decode(bytes);
  const matches = text.match(/\/Type\s*\/Page(?!s)/g);
  return matches ? matches.length : 0;
}

function isPdfEncrypted(bytes: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(bytes);
  return /\/Encrypt\b/.test(text);
}

function pdfQuickInfo(args: { bytes: number[] }): { pageCount: number; encrypted: boolean } {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  return { pageCount: countPdfPages(bytes), encrypted: isPdfEncrypted(bytes) };
}

function pdfMerge(args: {
  inputs: number[][];
  outputFileName: string;
}): { relativePath: string; fileName: string; sizeBytes: number } {
  if (args.inputs.length < 2) throw "merge_needs_at_least_two_inputs";
  let totalPages = 0;
  for (const input of args.inputs) {
    const bytes = new Uint8Array(input);
    assertPdfSignature(bytes);
    if (isPdfEncrypted(bytes)) throw "encrypted_pdf_not_supported";
    totalPages += countPdfPages(bytes);
  }
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "output.pdf";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode(`%PDF-1.4\n% merged ${totalPages} pages\n`);
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(new Blob([fakeBytes], { type: "application/pdf" })),
  );
  return { relativePath, fileName, sizeBytes: fakeBytes.length };
}

function pdfSplit(args: {
  bytes: number[];
  ranges: { fileStem: string; pages: number[] }[];
}): { relativePath: string; fileName: string; sizeBytes: number }[] {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  if (isPdfEncrypted(bytes)) throw "encrypted_pdf_not_supported";
  const pageCount = countPdfPages(bytes);
  if (args.ranges.length === 0) throw "no_pages_selected";

  const jobId = crypto.randomUUID();
  return args.ranges.map((range) => {
    if (range.pages.length === 0) throw "no_pages_selected";
    if (range.pages.some((p) => p === 0 || p > pageCount)) throw "page_out_of_range";
    const fileName = `${range.fileStem}.pdf`;
    const relativePath = `document_tools_output/${jobId}/${fileName}`;
    const fakeBytes = new TextEncoder().encode(
      `%PDF-1.4\n% extracted pages ${range.pages.join(",")}\n`,
    );
    documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
    blobUrlsByRelativePath.set(
      relativePath,
      URL.createObjectURL(new Blob([fakeBytes], { type: "application/pdf" })),
    );
    return { relativePath, fileName, sizeBytes: fakeBytes.length };
  });
}

function pdfOrganize(args: {
  bytes: number[];
  pages: { sourcePage: number; rotateBy: number }[];
  outputFileName: string;
}): { relativePath: string; fileName: string; sizeBytes: number } {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  if (isPdfEncrypted(bytes)) throw "encrypted_pdf_not_supported";
  const pageCount = countPdfPages(bytes);
  if (args.pages.length === 0) throw "no_pages_selected";
  for (const p of args.pages) {
    if (p.rotateBy % 90 !== 0) throw "invalid_rotation";
    if (p.sourcePage === 0 || p.sourcePage > pageCount) throw "page_out_of_range";
  }
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "organized.pdf";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode(
    `%PDF-1.4\n% organized ${args.pages.length} pages\n`,
  );
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(new Blob([fakeBytes], { type: "application/pdf" })),
  );
  return { relativePath, fileName, sizeBytes: fakeBytes.length };
}

function sniffImageMimeTypeForDocTools(bytes: Uint8Array): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function imagesToPdf(args: {
  images: number[][];
  options: { pageSize: string; orientation: string; fit: string; quality: string };
  outputFileName: string;
}): { relativePath: string; fileName: string; sizeBytes: number } {
  if (args.images.length === 0) throw "no_images_selected";
  for (const input of args.images) {
    const bytes = new Uint8Array(input);
    if (!sniffImageMimeTypeForDocTools(bytes)) throw "unsupported_image_type";
  }
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "images.pdf";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode(
    `%PDF-1.4\n% ${args.images.length} image pages (${args.options.quality})\n`,
  );
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(new Blob([fakeBytes], { type: "application/pdf" })),
  );
  return { relativePath, fileName, sizeBytes: fakeBytes.length };
}

function pageToPdf(args: {
  title: string;
  ops: unknown[];
  options: { pageSize: string };
  outputFileName: string;
}): { relativePath: string; fileName: string; sizeBytes: number } {
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "page.pdf";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode(
    `%PDF-1.4\n% "${args.title}" — ${args.ops.length} draw ops (${args.options.pageSize})\n`,
  );
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(new Blob([fakeBytes], { type: "application/pdf" })),
  );
  return { relativePath, fileName, sizeBytes: fakeBytes.length };
}

function pageToDocx(args: {
  title: string;
  ops: unknown[];
  outputFileName: string;
}): { relativePath: string; fileName: string; sizeBytes: number } {
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "page.docx";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode(`PK\x03\x04 fake docx "${args.title}" — ${args.ops.length} draw ops\n`);
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(
      new Blob([fakeBytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
    ),
  );
  return { relativePath, fileName, sizeBytes: fakeBytes.length };
}

function saveDocumentToolOutputs(args: {
  files: { fileName: string; bytes: number[] }[];
}): { relativePath: string; fileName: string; sizeBytes: number }[] {
  if (args.files.length === 0) throw "no_files_to_save";
  const jobId = crypto.randomUUID();
  return args.files.map((file) => {
    const bytes = new Uint8Array(file.bytes);
    const relativePath = `document_tools_output/${jobId}/${file.fileName}`;
    documentToolOutputs.set(relativePath, { fileName: file.fileName, sizeBytes: bytes.length });
    blobUrlsByRelativePath.set(
      relativePath,
      URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" })),
    );
    return { relativePath, fileName: file.fileName, sizeBytes: bytes.length };
  });
}

function pdfInspect(args: { bytes: number[] }): {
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
} {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  const encrypted = isPdfEncrypted(bytes);
  const pageCount = countPdfPages(bytes);
  const text = new TextDecoder("latin1").decode(bytes);
  const versionMatch = /%PDF-(\d\.\d)/.exec(text);
  return {
    pageCount,
    version: versionMatch ? versionMatch[1] : "1.4",
    title: null,
    author: null,
    subject: null,
    keywords: null,
    creator: null,
    producer: null,
    creationDate: null,
    modificationDate: null,
    encrypted,
    hasSelectableText: encrypted ? null : /\bTj\b/.test(text),
    firstPageSize: encrypted ? null : [595, 842],
    uniformPageSize: encrypted ? null : true,
  };
}

/**
 * `check_libreoffice_availability` mock — Playwright drives a plain
 * browser, so there is no real macOS filesystem/process to probe here.
 * Always reports "unavailable", the same real, honest finding this
 * development machine itself has (see docs/SESSION_HANDOFF.md) — never
 * a fabricated "ready" state.
 */
function checkLibreOfficeAvailability(): { status: string; version: string | null } {
  return { status: "unavailable", version: null };
}

/**
 * `pdf_to_docx`/`pdf_scanned_page_summary` mocks. Reuses the same
 * `/Type /Page` marker count as `pdfQuickInfo`, and treats a fixture
 * PDF as having "selectable text" when it contains a real `Tj` text-
 * showing operator (the same simple, real-content heuristic
 * `pdfInspect`'s mock already uses) — so `no-text.pdf` genuinely
 * exercises the scanned-PDF path here too, not a hardcoded flag.
 */
function pdfToDocx(args: {
  bytes: number[];
  outputFileName: string;
}): { status: string; output?: { relativePath: string; fileName: string; sizeBytes: number } } {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  if (isPdfEncrypted(bytes)) throw "encrypted_pdf_not_supported";
  const text = new TextDecoder("latin1").decode(bytes);
  if (!/\bTj\b/.test(text)) {
    return { status: "scannedPdfDetected" };
  }
  const jobId = crypto.randomUUID();
  const fileName = args.outputFileName || "converted.docx";
  const relativePath = `document_tools_output/${jobId}/${fileName}`;
  const fakeBytes = new TextEncoder().encode("PK\x03\x04 fake docx");
  documentToolOutputs.set(relativePath, { fileName, sizeBytes: fakeBytes.length });
  blobUrlsByRelativePath.set(
    relativePath,
    URL.createObjectURL(new Blob([fakeBytes], { type: "application/octet-stream" })),
  );
  return { status: "converted", output: { relativePath, fileName, sizeBytes: fakeBytes.length } };
}

function pdfScannedPageSummary(args: { bytes: number[] }): [number, number] {
  const bytes = new Uint8Array(args.bytes);
  assertPdfSignature(bytes);
  if (isPdfEncrypted(bytes)) throw "encrypted_pdf_not_supported";
  const total = countPdfPages(bytes);
  const text = new TextDecoder("latin1").decode(bytes);
  const withText = /\bTj\b/.test(text) ? total : 0;
  return [withText, total];
}

export function installFakeTauriInternals(): void {
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      switch (cmd) {
        case "plugin:path|resolve_directory":
          return MOCK_APP_DATA_DIR;
        case "plugin:path|join":
          return (args.paths as string[]).join("/");
        case "import_attachment_from_bytes":
          return importAttachmentFromBytes(args as { bytes: number[]; originalName?: string | null });
        case "reveal_attachment_in_finder":
        case "open_attachment_external": {
          const id = args.attachmentId as string | undefined;
          if (!id || !attachmentsById.has(id)) throw "attachment_not_found";
          return null;
        }
        case "plugin:opener|open_url": {
          // Real Tauri opens the URL in the system's default browser —
          // there is no such thing in a Playwright-driven browser tab,
          // so this just records the call for the test to assert on
          // (`window.__nexanoteOpenedUrls`) rather than actually
          // navigating anywhere.
          const url = args.url as string;
          (window as unknown as { __nexanoteOpenedUrls: string[] }).__nexanoteOpenedUrls ??= [];
          (window as unknown as { __nexanoteOpenedUrls: string[] }).__nexanoteOpenedUrls.push(url);
          return null;
        }
        case "pdf_quick_info":
          return pdfQuickInfo(args as { bytes: number[] });
        case "pdf_merge":
          return pdfMerge(args as { inputs: number[][]; outputFileName: string });
        case "pdf_split":
          return pdfSplit(
            args as { bytes: number[]; ranges: { fileStem: string; pages: number[] }[] },
          );
        case "pdf_organize":
          return pdfOrganize(
            args as {
              bytes: number[];
              pages: { sourcePage: number; rotateBy: number }[];
              outputFileName: string;
            },
          );
        case "images_to_pdf":
          return imagesToPdf(
            args as {
              images: number[][];
              options: { pageSize: string; orientation: string; fit: string; quality: string };
              outputFileName: string;
            },
          );
        case "page_to_pdf":
          return pageToPdf(
            args as {
              title: string;
              ops: unknown[];
              options: { pageSize: string };
              outputFileName: string;
            },
          );
        case "page_to_docx":
          return pageToDocx(
            args as {
              title: string;
              ops: unknown[];
              outputFileName: string;
            },
          );
        case "save_document_tool_outputs":
          return saveDocumentToolOutputs(
            args as { files: { fileName: string; bytes: number[] }[] },
          );
        case "pdf_inspect":
          return pdfInspect(args as { bytes: number[] });
        case "check_libreoffice_availability":
          return checkLibreOfficeAvailability();
        case "pdf_to_docx":
          return pdfToDocx(args as { bytes: number[]; outputFileName: string });
        case "pdf_scanned_page_summary":
          return pdfScannedPageSummary(args as { bytes: number[] });
        case "reveal_document_tool_output":
        case "open_document_tool_output": {
          const relativePath = args.relativePath as string | undefined;
          if (!relativePath || !documentToolOutputs.has(relativePath)) {
            throw "invalid_output_reference";
          }
          return null;
        }
        default:
          throw new Error(`fakeTauriInternals: unmocked command "${cmd}"`);
      }
    },
    convertFileSrc: (path: string) => {
      const relativePath = path.startsWith(MOCK_APP_DATA_DIR + "/")
        ? path.slice(MOCK_APP_DATA_DIR.length + 1)
        : path;
      return blobUrlsByRelativePath.get(relativePath) ?? path;
    },
    transformCallback: () => 0,
    unregisterCallback: () => {},
  };
}
