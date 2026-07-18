import { appDataDir, join } from "@tauri-apps/api/path";
import { convertFileSrc } from "@tauri-apps/api/core";

/**
 * Builds a WebView-loadable URL for a stored attachment's `relative_path`,
 * via Tauri's asset protocol (scoped to `$APPDATA/attachments/images/**` —
 * see `src-tauri/tauri.conf.json`). The absolute path is computed fresh on
 * every call and never persisted anywhere (not in SQLite, not in page
 * content JSON, not cached across app restarts) — see
 * docs/ATTACHMENT_ARCHITECTURE.md "Runtime URL Resolution". Missing-file
 * detection is deliberately not done here: the caller renders this URL in
 * an `<img>` and reacts to its `onError` event, which is a simpler and
 * more reliable signal than a separate existence check racing the actual
 * load (see `src/components/editor/blocks/ImageBlock.tsx`).
 */
export async function resolveAttachmentDisplayUrl(relativePath: string): Promise<string> {
  const base = await appDataDir();
  const absolute = await join(base, relativePath);
  return convertFileSrc(absolute);
}
