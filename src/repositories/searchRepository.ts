import type { SqlDriver } from "../db/sqlDriver";
import { withTransaction } from "../db/transaction";
import { nowIso } from "../domain/common";
import { AppError } from "../domain/errors";
import { detectSearchCapabilities } from "../lib/search/searchCapabilities";
import { computeSearchDocumentHash } from "../lib/search/searchContentHash";
import { buildFts5MatchExpression, normalizeSearchQuery } from "../lib/search/searchQueryNormalization";
import { SNIPPET_MATCH_END, SNIPPET_MATCH_START, parseSnippetMarkers, snippetHasMatch } from "../lib/search/searchSnippet";
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  searchDocumentKey,
  type RebuildResult,
  type ReconcileResult,
  type SearchDocumentInput,
  type SearchEntityType,
  type SearchHit,
  type SearchIndexStatus,
  type SearchMatchField,
  type SearchQuery,
  type SearchResponse,
} from "../lib/search/searchTypes";

/** Matches migration `0011_search_fts5`'s version — bumped only if a future migration changes this schema. */
export const SEARCH_SCHEMA_VERSION = 11;

/** Column weights for FTS5's `bm25()` (title, body, metadata_text) — a title match ranks well above a body-only match, a body match above a metadata-only match. Deliberately documented, deliberately not tuned per-query; see `searchRepository.test.ts` "ranking" for the tests backing this specific ordering. */
const BM25_WEIGHTS = { title: 3.0, body: 1.0, metadataText: 0.5 } as const;

export class SearchRebuildInProgressError extends AppError {
  constructor() {
    super("VALIDATION_FAILED", "A search index rebuild or reconciliation is already running");
    this.name = "SearchRebuildInProgressError";
  }
}

export interface SearchRepository {
  /** Insert-or-update one entity's search document. Skips the (relatively expensive) FTS text rewrite when the computed content hash is unchanged from what's already indexed — a coordinate-only whiteboard edit or a page save with identical extracted text never touches the FTS table, only a cheap metadata timestamp touch. Always clears any prior `is_deleted` flag (this is also how "restore" re-activates a trashed entity's search visibility, always from fresh content, never resurrecting stale text). */
  upsertDocument(input: SearchDocumentInput): Promise<{ changed: boolean; wasNew: boolean }>;
  /** Removes the entity from active search results immediately (its FTS row is deleted) while keeping the metadata row (`is_deleted = 1`) — restoring calls `upsertDocument` again with fresh content. A no-op for an entity that was never indexed. */
  markDocumentTrashed(entityType: SearchEntityType, entityId: string): Promise<void>;
  /** Fully removes both the metadata row and any FTS row — used for permanent deletion. A no-op for an entity that was never indexed. */
  deleteDocumentPermanently(entityType: SearchEntityType, entityId: string): Promise<void>;
  search(query: SearchQuery): Promise<SearchResponse>;
  /** Reconciles the index against the full, authoritative set of current canonical documents: any active index row not present in `documents` is marked trashed (the entity was deleted since the last rebuild), every provided document is upserted. Rejects with {@link SearchRebuildInProgressError} if another rebuild/reconcile is already running on this repository instance. */
  rebuildIndex(documents: readonly SearchDocumentInput[]): Promise<RebuildResult>;
  /** Same underlying sync as {@link rebuildIndex}, framed around drift-repair reporting (missing/orphaned/hash-mismatched/stale-trashed rows) rather than bulk scan counters. Also rejects with {@link SearchRebuildInProgressError} when a rebuild/reconcile is already in progress. */
  reconcileIndex(documents: readonly SearchDocumentInput[]): Promise<ReconcileResult>;
  getIndexStatus(): Promise<SearchIndexStatus>;
}

interface SearchDocumentRow {
  id: number;
  content_hash: string;
  is_deleted: number;
}

interface SearchCountRow {
  page_count: number;
  whiteboard_count: number;
  stale_count: number;
}

interface SearchMetaRow {
  last_rebuild_at: string | null;
}

interface SearchHitRow {
  entity_type: SearchEntityType;
  entity_id: string;
  title: string;
  updated_at: string;
  score: number;
  title_snippet: string;
  body_snippet: string;
  metadata_snippet: string;
}

async function findExistingRow(
  driver: SqlDriver,
  entityType: SearchEntityType,
  entityId: string,
): Promise<SearchDocumentRow | null> {
  const rows = await driver.select<SearchDocumentRow>(
    "SELECT id, content_hash, is_deleted FROM search_documents WHERE entity_type = ? AND entity_id = ?",
    [entityType, entityId],
  );
  return rows[0] ?? null;
}

interface UpsertOutcome {
  changed: boolean;
  /** `true` only when no row existed for this entity at all before this call — distinct from "changed", which also covers an existing (possibly previously-trashed) row whose content was rewritten. Used by `syncDocuments` to report `missingIndexed` vs `hashMismatchesRepaired` separately. */
  wasNew: boolean;
}

/**
 * Non-transactional core of the upsert. Callable both standalone (wrapped
 * in its own transaction by {@link upsertDocumentImpl}) and from within
 * `syncDocuments`'s already-open transaction — plain `BEGIN`/`COMMIT`
 * does not support nesting, so `syncDocuments` must call this directly
 * rather than the transaction-wrapping `*Impl` function.
 */
async function upsertDocumentCore(driver: SqlDriver, input: SearchDocumentInput): Promise<UpsertOutcome> {
  const hash = await computeSearchDocumentHash(input);
  const key = searchDocumentKey(input.entityType, input.entityId);
  const now = nowIso();

  const existing = await findExistingRow(driver, input.entityType, input.entityId);

  if (!existing) {
    const result = await driver.execute(
      `INSERT INTO search_documents
         (document_key, entity_type, entity_id, parent_entity_id, title, content_hash, source_updated_at, indexed_at, is_deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [key, input.entityType, input.entityId, input.parentEntityId, input.title, hash, input.sourceUpdatedAt, now],
    );
    const id = result.lastInsertId;
    await driver.execute("INSERT INTO search_documents_fts (rowid, title, body, metadata_text) VALUES (?, ?, ?, ?)", [
      id,
      input.title,
      input.body,
      input.metadataText,
    ]);
    return { changed: true, wasNew: true };
  }

  const unchanged = existing.content_hash === hash && existing.is_deleted === 0;
  if (unchanged) {
    await driver.execute("UPDATE search_documents SET source_updated_at = ?, indexed_at = ? WHERE id = ?", [
      input.sourceUpdatedAt,
      now,
      existing.id,
    ]);
    return { changed: false, wasNew: false };
  }

  const wasTrashed = existing.is_deleted === 1;
  await driver.execute(
    `UPDATE search_documents
     SET title = ?, parent_entity_id = ?, content_hash = ?, source_updated_at = ?, indexed_at = ?, is_deleted = 0
     WHERE id = ?`,
    [input.title, input.parentEntityId, hash, input.sourceUpdatedAt, now, existing.id],
  );
  if (wasTrashed) {
    // `markTrashedCore` deletes the FTS row entirely (see below) —
    // restoring must re-INSERT with the same stable rowid, since an
    // UPDATE against a rowid that no longer exists in the FTS table
    // silently affects zero rows.
    await driver.execute("INSERT INTO search_documents_fts (rowid, title, body, metadata_text) VALUES (?, ?, ?, ?)", [
      existing.id,
      input.title,
      input.body,
      input.metadataText,
    ]);
  } else {
    // FTS5 (non-external-content) tables support a real UPDATE for
    // existing rowids — no delete-then-reinsert needed.
    await driver.execute("UPDATE search_documents_fts SET title = ?, body = ?, metadata_text = ? WHERE rowid = ?", [
      input.title,
      input.body,
      input.metadataText,
      existing.id,
    ]);
  }
  return { changed: true, wasNew: false };
}

async function upsertDocumentImpl(driver: SqlDriver, input: SearchDocumentInput): Promise<UpsertOutcome> {
  return withTransaction(driver, () => upsertDocumentCore(driver, input));
}

/** Non-transactional core of trashing — see {@link upsertDocumentCore} for why `syncDocuments` needs this split. */
async function markTrashedCore(driver: SqlDriver, entityType: SearchEntityType, entityId: string): Promise<void> {
  const existing = await findExistingRow(driver, entityType, entityId);
  if (!existing) return;
  await driver.execute("UPDATE search_documents SET is_deleted = 1, indexed_at = ? WHERE id = ?", [nowIso(), existing.id]);
  await driver.execute("DELETE FROM search_documents_fts WHERE rowid = ?", [existing.id]);
}

async function markTrashedImpl(driver: SqlDriver, entityType: SearchEntityType, entityId: string): Promise<void> {
  return withTransaction(driver, () => markTrashedCore(driver, entityType, entityId));
}

async function deletePermanentlyImpl(driver: SqlDriver, entityType: SearchEntityType, entityId: string): Promise<void> {
  await withTransaction(driver, async () => {
    const existing = await findExistingRow(driver, entityType, entityId);
    if (!existing) return;
    await driver.execute("DELETE FROM search_documents_fts WHERE rowid = ?", [existing.id]);
    await driver.execute("DELETE FROM search_documents WHERE id = ?", [existing.id]);
  });
}

async function getIndexStatusImpl(driver: SqlDriver, rebuilding: boolean): Promise<SearchIndexStatus> {
  const capabilities = await detectSearchCapabilities(driver);
  if (!capabilities.fts5Available) {
    return {
      state: "unavailable",
      fts5Available: false,
      indexedPageCount: 0,
      indexedWhiteboardCount: 0,
      staleCount: 0,
      lastRebuildAt: null,
      schemaVersion: SEARCH_SCHEMA_VERSION,
      detail: capabilities.detail,
    };
  }

  try {
    const [countRows, metaRows] = await Promise.all([
      driver.select<SearchCountRow>(
        `SELECT
           (SELECT COUNT(*) FROM search_documents WHERE entity_type = 'page' AND is_deleted = 0) AS page_count,
           (SELECT COUNT(*) FROM search_documents WHERE entity_type = 'whiteboard' AND is_deleted = 0) AS whiteboard_count,
           (SELECT COUNT(*) FROM search_documents WHERE is_deleted = 1) AS stale_count`,
      ),
      driver.select<SearchMetaRow>("SELECT last_rebuild_at FROM search_index_meta WHERE id = 1"),
    ]);
    const counts = countRows[0];
    return {
      state: rebuilding ? "rebuilding" : "ready",
      fts5Available: true,
      indexedPageCount: counts?.page_count ?? 0,
      indexedWhiteboardCount: counts?.whiteboard_count ?? 0,
      staleCount: counts?.stale_count ?? 0,
      lastRebuildAt: metaRows[0]?.last_rebuild_at ?? null,
      schemaVersion: SEARCH_SCHEMA_VERSION,
      detail: null,
    };
  } catch {
    // The schema/tables genuinely not existing yet (e.g. migration
    // 0011 hasn't run in this exact database) is reported as
    // "unavailable", not thrown — search unavailability must never
    // block the rest of the app.
    return {
      state: "unavailable",
      fts5Available: capabilities.fts5Available,
      indexedPageCount: 0,
      indexedWhiteboardCount: 0,
      staleCount: 0,
      lastRebuildAt: null,
      schemaVersion: SEARCH_SCHEMA_VERSION,
      detail: "Search tables are not initialized",
    };
  }
}

interface SyncCounters {
  scanned: number;
  /** Newly indexed (no prior row at all) — `RebuildResult.indexed` combines this with `hashMismatchesRepaired`; `ReconcileResult.missingIndexed` reports it alone. */
  newlyIndexed: number;
  /** Existing row, content hash differed (or the row was previously trashed and is now active again with fresh content) — reindexed. */
  hashMismatchesRepaired: number;
  unchanged: number;
  trashedRemoved: number;
}

/** The one real synchronization routine both `rebuildIndex` and `reconcileIndex` are built on — never duplicated between them. `documents` is treated as the full, authoritative set of entities that should currently be *actively searchable*; any existing active index row not present in it is marked trashed (never permanently deleted here) — a conservative default that never destroys a metadata row this routine can't be sure is truly gone versus merely excluded from this particular sync call. */
async function syncDocuments(driver: SqlDriver, documents: readonly SearchDocumentInput[]): Promise<SyncCounters> {
  return withTransaction(driver, async () => {
    const activeKeyRows = await driver.select<{ document_key: string }>(
      "SELECT document_key FROM search_documents WHERE is_deleted = 0",
    );
    const activeKeysBefore = new Set(activeKeyRows.map((r) => r.document_key));
    const providedKeys = new Set(documents.map((d) => searchDocumentKey(d.entityType, d.entityId)));

    let newlyIndexed = 0;
    let hashMismatchesRepaired = 0;
    let unchanged = 0;
    for (const document of documents) {
      const result = await upsertDocumentCore(driver, document);
      if (result.wasNew) newlyIndexed += 1;
      else if (result.changed) hashMismatchesRepaired += 1;
      else unchanged += 1;
    }

    let trashedRemoved = 0;
    for (const key of activeKeysBefore) {
      if (providedKeys.has(key)) continue;
      const separatorIndex = key.indexOf(":");
      const entityType = key.slice(0, separatorIndex) as SearchEntityType;
      const entityId = key.slice(separatorIndex + 1);
      await markTrashedCore(driver, entityType, entityId);
      trashedRemoved += 1;
    }

    await driver.execute("UPDATE search_index_meta SET last_rebuild_at = ? WHERE id = 1", [nowIso()]);

    return { scanned: documents.length, newlyIndexed, hashMismatchesRepaired, unchanged, trashedRemoved };
  });
}

function buildSearchHit(row: SearchHitRow): SearchHit {
  const matchFields: SearchMatchField[] = [];
  if (snippetHasMatch(row.title_snippet)) matchFields.push("title");
  if (snippetHasMatch(row.body_snippet)) matchFields.push("body");
  if (snippetHasMatch(row.metadata_snippet)) matchFields.push("metadataText");

  // Prefer a body-region snippet (the most useful "why did this
  // match" context), then metadata, then fall back to a plain
  // (non-highlighted) leading fragment of the title itself so a
  // title-only match still returns *some* snippet rather than an
  // empty string.
  const rawSnippet = snippetHasMatch(row.body_snippet)
    ? row.body_snippet
    : snippetHasMatch(row.metadata_snippet)
      ? row.metadata_snippet
      : row.title_snippet;
  const { text } = parseSnippetMarkers(rawSnippet);

  return {
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title,
    snippet: text,
    score: row.score,
    updatedAt: row.updated_at,
    matchFields,
  };
}

async function searchImpl(driver: SqlDriver, query: SearchQuery, rebuilding: boolean): Promise<SearchResponse> {
  const start = Date.now();
  const normalizedQuery = normalizeSearchQuery(query.query);
  const indexStatus = await getIndexStatusImpl(driver, rebuilding);
  const matchExpression = buildFts5MatchExpression(normalizedQuery);

  if (!matchExpression || !indexStatus.fts5Available) {
    return { hits: [], hasMore: false, normalizedQuery, elapsedMs: Date.now() - start, indexStatus };
  }

  const limit = Math.max(1, Math.min(query.limit ?? DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT));
  const offset = Math.max(0, query.offset ?? 0);

  const params: unknown[] = [
    SNIPPET_MATCH_START,
    SNIPPET_MATCH_END,
    SNIPPET_MATCH_START,
    SNIPPET_MATCH_END,
    SNIPPET_MATCH_START,
    SNIPPET_MATCH_END,
    matchExpression,
  ];
  let entityFilter = "";
  if (query.entityTypes && query.entityTypes.length > 0) {
    entityFilter = ` AND sd.entity_type IN (${query.entityTypes.map(() => "?").join(", ")})`;
    params.push(...query.entityTypes);
  }
  params.push(limit + 1, offset);

  const rows = await driver.select<SearchHitRow>(
    `SELECT
       sd.entity_type AS entity_type,
       sd.entity_id AS entity_id,
       sd.title AS title,
       sd.source_updated_at AS updated_at,
       (-1.0 * bm25(search_documents_fts, ${BM25_WEIGHTS.title}, ${BM25_WEIGHTS.body}, ${BM25_WEIGHTS.metadataText})) AS score,
       snippet(search_documents_fts, 0, ?, ?, '', 12) AS title_snippet,
       snippet(search_documents_fts, 1, ?, ?, '…', 20) AS body_snippet,
       snippet(search_documents_fts, 2, ?, ?, '…', 20) AS metadata_snippet
     FROM search_documents_fts
     JOIN search_documents sd ON sd.id = search_documents_fts.rowid
     WHERE search_documents_fts MATCH ?
       AND sd.is_deleted = 0${entityFilter}
     ORDER BY score DESC, sd.source_updated_at DESC, sd.id ASC
     LIMIT ? OFFSET ?`,
    params,
  );

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;

  return {
    hits: pageRows.map(buildSearchHit),
    hasMore,
    normalizedQuery,
    elapsedMs: Date.now() - start,
    indexStatus,
  };
}

export function createSearchRepository(driver: SqlDriver): SearchRepository {
  let rebuilding = false;

  async function runSync(documents: readonly SearchDocumentInput[]): Promise<SyncCounters> {
    if (rebuilding) throw new SearchRebuildInProgressError();
    rebuilding = true;
    try {
      return await syncDocuments(driver, documents);
    } finally {
      rebuilding = false;
    }
  }

  return {
    upsertDocument: (input) => upsertDocumentImpl(driver, input),
    markDocumentTrashed: (entityType, entityId) => markTrashedImpl(driver, entityType, entityId),
    deleteDocumentPermanently: (entityType, entityId) => deletePermanentlyImpl(driver, entityType, entityId),
    search: (query) => searchImpl(driver, query, rebuilding),
    getIndexStatus: () => getIndexStatusImpl(driver, rebuilding),

    async rebuildIndex(documents) {
      const start = Date.now();
      const counters = await runSync(documents);
      return {
        scanned: counters.scanned,
        indexed: counters.newlyIndexed + counters.hashMismatchesRepaired,
        unchanged: counters.unchanged,
        removed: counters.trashedRemoved,
        failed: 0,
        durationMs: Date.now() - start,
      };
    },

    async reconcileIndex(documents) {
      const start = Date.now();
      const counters = await runSync(documents);
      return {
        missingIndexed: counters.newlyIndexed,
        hashMismatchesRepaired: counters.hashMismatchesRepaired,
        trashedRemoved: counters.trashedRemoved,
        durationMs: Date.now() - start,
      };
    },
  };
}
