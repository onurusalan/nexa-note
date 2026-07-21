/**
 * Phase 14 — deterministic content hashing for change detection. Same
 * SHA-256-over-canonical-JSON pattern `versionHash.ts`
 * (page/template version dedup) and `useWhiteboardAutosave.ts`'s own
 * `computeSceneHash` already use — not a fourth hashing scheme.
 *
 * Hashes only the fields that affect *search* relevance
 * (`entityType`/`title`/`body`/`metadataText`) — deliberately excludes
 * `sourceUpdatedAt` (a timestamp changing alone must never force a
 * reindex) and, by construction, anything the extractor itself already
 * excludes (coordinates, versions, element/frame/group ids, viewport
 * state). A coordinate-only whiteboard edit or a zoom/pan/selection
 * change never changes the extracted `body`/`metadataText`, so it
 * never changes this hash either — see `whiteboardTextExtraction.ts`.
 */

import type { SearchDocumentInput } from "./searchTypes";

export async function computeSearchDocumentHash(
  input: Pick<SearchDocumentInput, "entityType" | "title" | "body" | "metadataText">,
): Promise<string> {
  const canonical = JSON.stringify({
    entityType: input.entityType,
    title: input.title,
    body: input.body,
    metadataText: input.metadataText,
  });
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
