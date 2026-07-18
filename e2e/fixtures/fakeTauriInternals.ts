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
  kindDir: "images" | "pdf" | "files",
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
    originalName: args.originalName ?? null,
  };
}

/** Registers a just-created attachment's relative path against a synthetic id, so `reveal_attachment_in_finder`/`open_attachment_external` (UUID-only, Phase B) can be simulated without a real database lookup. Called by `inMemoryAttachmentRepository.ts` after every `createAttachment`. */
export function registerFakeAttachmentPath(id: string, relativePath: string): void {
  attachmentsById.set(id, { relativePath });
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
