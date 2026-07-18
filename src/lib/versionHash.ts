/**
 * Deterministic SHA-256 hash used to decide whether a new automatic
 * version snapshot is actually needed (unchanged content since the last
 * version must not produce a duplicate row) and whether a recovery draft
 * still differs from canonical content. See
 * docs/VERSION_HISTORY_ARCHITECTURE.md "Hashing and Canonicalization".
 *
 * Deliberately hashes only `{ title, contentJson, contentSchemaVersion }`
 * — never runtime/UI state (current PDF page, zoom, search query,
 * selection, panel state) and never a timestamp, so two saves that
 * produce logically identical content always hash identically regardless
 * of when they happened. `contentJson` must already be the canonical
 * serialized form (`serializeBlocks`'s output) — this function does not
 * re-serialize or re-sort it, so callers must pass the same string that
 * would actually be persisted.
 */
export async function computeVersionHash(
  title: string,
  contentJson: string,
  contentSchemaVersion: number,
): Promise<string> {
  const canonical = JSON.stringify({ title, contentJson, contentSchemaVersion });
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
