/**
 * `nexanote://page/<uuid>` — the only link scheme a whiteboard element
 * may open internally; anything else (a real external URL, or an
 * unsafe scheme like `javascript:`/`file:`) is never opened
 * automatically. See docs/WHITEBOARD_ARCHITECTURE.md "Page Links".
 *
 * Deliberately its own file, not part of `WhiteboardCanvas.tsx` — that
 * component imports `@excalidraw/excalidraw` at module scope (fine,
 * since it's always `React.lazy()`-loaded), but this pure parsing
 * function has no such dependency and needs to stay importable from a
 * plain Vitest unit test without pulling Excalidraw's runtime in.
 */
const PAGE_LINK_PATTERN = /^nexanote:\/\/page\/([0-9a-f-]+)$/i;

export function parsePageLink(link: string | null | undefined): string | null {
  if (!link) return null;
  const match = PAGE_LINK_PATTERN.exec(link);
  return match ? match[1] : null;
}

export function makePageLink(pageId: string): string {
  return `nexanote://page/${pageId}`;
}
