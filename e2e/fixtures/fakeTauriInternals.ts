/**
 * Test-only simulation of `window.__TAURI_INTERNALS__` (added Phase 2C1),
 * used exclusively by the Playwright browser fixture — the real app never
 * imports this file. Real Tauri IPC does not exist in a plain browser
 * (Playwright drives WebKit directly, not a Tauri window — see
 * docs/TESTING_STRATEGY.md "Browser-Level Test Strategy"), so this
 * provides a minimal, behavior-matching stand-in for exactly the calls
 * NexaNote's attachment code makes (`@tauri-apps/api/path`'s
 * `appDataDir`/`join`, `@tauri-apps/api/core`'s `invoke`/`convertFileSrc`),
 * implemented with real Web APIs (`crypto.subtle.digest` for SHA-256, an
 * `Image` element for real dimension decoding) so it exercises the same
 * validation *logic* as `src-tauri/src/attachments.rs` — real content
 * sniffing, real hashing, real dimension checks — without a Rust process.
 */

const MOCK_APP_DATA_DIR = "/mock/app-data";
const blobUrlsByRelativePath = new Map<string, string>();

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

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

async function importAttachmentFromBytes(args: {
  bytes: number[];
  originalName?: string | null;
}): Promise<unknown> {
  const bytes = new Uint8Array(args.bytes);
  if (bytes.length === 0) throw "invalid_image";
  if (bytes.length > MAX_FILE_SIZE_BYTES) throw "image_too_large";

  const mimeType = sniffImageMimeType(bytes);
  if (!mimeType) throw "unsupported_image_type";

  const blob = new Blob([bytes], { type: mimeType });
  let dims: { width: number; height: number };
  try {
    dims = await decodeImageDimensions(blob);
  } catch {
    throw "invalid_image";
  }

  const hash = await sha256Hex(bytes);
  const ext = mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1];
  const relativePath = `attachments/images/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash}.${ext}`;
  // Mirrors the real Rust command's dedup behavior: identical bytes reuse
  // the existing stored file rather than being written again.
  if (!blobUrlsByRelativePath.has(relativePath)) {
    blobUrlsByRelativePath.set(relativePath, URL.createObjectURL(blob));
  }

  return {
    relativePath,
    mimeType,
    sizeBytes: bytes.length,
    sha256: hash,
    width: dims.width,
    height: dims.height,
    originalName: args.originalName ?? null,
  };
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
          return null;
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
