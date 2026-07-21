/**
 * Phase 14 — shared search types. This module is the one place both
 * the search repository (`searchRepository.ts`) and a future Phase 15
 * UI import from — deliberately Excalidraw-free, Tauri-free, and
 * DOM-free so it's safe to import from anywhere (including eagerly
 * from `AppRoutes.tsx`) without pulling in anything heavy. See
 * docs/SEARCH_FTS5_FOUNDATION.md "Search document model".
 */

/** The three entity types this phase actually indexes. Attachment metadata is deliberately deferred — see docs/SEARCH_FTS5_FOUNDATION.md "Known limitations". Reserved for future entity types: none added speculatively. */
export type SearchEntityType = "page" | "whiteboard";

/**
 * One row's worth of searchable content, as computed by the extractor
 * for a given entity — the *input* to `upsertDocument`. Never persisted
 * or returned to the UI as-is; `entityId` is used for navigation but a
 * `SearchHit`'s own fields are what actually reach the UI.
 *
 * `key` is namespaced (`"<entityType>:<entityId>"`, computed by
 * `searchDocumentKey` below) — **never** a raw Excalidraw element id or
 * any other UI-element identity. See
 * docs/WHITEBOARD_RELEASE_READINESS.md "Template instantiation and
 * shared element ids" for exactly why that matters: two whiteboards
 * cloned from the same template can share *element* ids, but they are
 * always two distinct *entities* with distinct `entityId`s (real
 * whiteboard row ids), so the search key is never ambiguous.
 */
export interface SearchDocumentInput {
  entityType: SearchEntityType;
  entityId: string;
  /** The page a whiteboard is embedded in, if any — reserved for future "search within this page" filtering; not queried against in this phase. */
  parentEntityId: string | null;
  title: string;
  /** Extracted, safe, visible body text — never raw JSON, never an id, never a path/URI. */
  body: string;
  /** Extracted, safe, secondary text (frame titles, decision-branch labels, etc.) kept separate from `body` so future ranking can weight it differently. */
  metadataText: string;
  /** The source entity's own `updated_at` (or scene/content timestamp) — used for stable tie-breaking, never as the primary rank. */
  sourceUpdatedAt: string;
}

export function searchDocumentKey(entityType: SearchEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

export interface SearchQuery {
  query: string;
  entityTypes?: readonly SearchEntityType[];
  limit?: number;
  offset?: number;
}

export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 100;
/** Bounds a pathological query string before it ever reaches SQLite — see `searchQueryNormalization.ts`. */
export const MAX_SEARCH_QUERY_LENGTH = 200;

export type SearchMatchField = "title" | "body" | "metadataText";

export interface SearchHit {
  entityType: SearchEntityType;
  entityId: string;
  title: string;
  /** A safe, plain-text snippet with sentinel match markers — see `searchSnippet.ts`. Never raw HTML. */
  snippet: string;
  score: number;
  updatedAt: string;
  matchFields: readonly SearchMatchField[];
}

export type SearchIndexState = "ready" | "unavailable" | "rebuilding" | "stale" | "error";

export interface SearchIndexStatus {
  state: SearchIndexState;
  fts5Available: boolean;
  indexedPageCount: number;
  indexedWhiteboardCount: number;
  staleCount: number;
  lastRebuildAt: string | null;
  schemaVersion: number;
  /** A short, user-safe explanation — never a raw SQLite error message, path, or content. Present only for `state === "error"`. */
  detail: string | null;
}

export interface SearchResponse {
  hits: readonly SearchHit[];
  hasMore: boolean;
  normalizedQuery: string;
  elapsedMs: number;
  indexStatus: SearchIndexStatus;
}

export interface RebuildResult {
  scanned: number;
  indexed: number;
  unchanged: number;
  removed: number;
  failed: number;
  durationMs: number;
}

export interface ReconcileResult {
  /** Canonical entities provided but not previously indexed at all. */
  missingIndexed: number;
  /** Previously indexed entities whose content hash no longer matched the canonical entity — reindexed with fresh content. */
  hashMismatchesRepaired: number;
  /** Previously active index rows not present in the provided (active) entity set — marked trashed (not permanently deleted; see `searchRepository.ts`'s `syncDocuments` doc comment for why removal is conservative here). */
  trashedRemoved: number;
  durationMs: number;
}
