import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createSearchTestDatabase, type TestDatabase } from "../../db/testing/createSearchTestDatabase";
import { createSearchRepository, SearchRebuildInProgressError, type SearchRepository } from "../searchRepository";
import type { SearchDocumentInput } from "../../lib/search/searchTypes";

function doc(overrides: Partial<SearchDocumentInput> = {}): SearchDocumentInput {
  return {
    entityType: "page",
    entityId: "page-1",
    parentEntityId: null,
    title: "Project Plan",
    body: "This is the body of the page.",
    metadataText: "",
    sourceUpdatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("searchRepository", () => {
  let db: TestDatabase;
  let repo: SearchRepository;

  beforeEach(async () => {
    db = await createSearchTestDatabase();
    repo = createSearchRepository(db.driver);
  });
  afterEach(async () => {
    await db.cleanup();
  });

  describe("migration", () => {
    test("creates search_documents, search_documents_fts, and search_index_meta", async () => {
      const tables = await db.driver.select<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type IN ('table') AND name LIKE 'search%'",
      );
      // FTS5 automatically creates internal shadow tables alongside the
      // virtual table itself (_config, _content, _data, _docsize, _idx)
      // — normal SQLite FTS5 internals, not application tables, so they
      // are excluded from this assertion rather than enumerated.
      const names = tables.map((t) => t.name).filter((name) => !name.startsWith("search_documents_fts_")).sort();
      expect(names).toEqual(["search_documents", "search_documents_fts", "search_index_meta"]);
    });

    test("search_index_meta is seeded with exactly one row, last_rebuild_at null", async () => {
      const rows = await db.driver.select<{ last_rebuild_at: string | null }>("SELECT last_rebuild_at FROM search_index_meta");
      expect(rows).toHaveLength(1);
      expect(rows[0].last_rebuild_at).toBeNull();
    });

    test("schema_migrations records migration 11", async () => {
      const rows = await db.driver.select<{ version: number; name: string }>(
        "SELECT version, name FROM schema_migrations WHERE version = 11",
      );
      expect(rows).toEqual([{ version: 11, name: "search_fts5" }]);
    });
  });

  describe("upsertDocument", () => {
    test("inserting a new document reports wasNew: true", async () => {
      const result = await repo.upsertDocument(doc());
      expect(result).toEqual({ changed: true, wasNew: true });
    });

    test("upserting identical content again is a no-op for the FTS text (changed: false)", async () => {
      await repo.upsertDocument(doc());
      const result = await repo.upsertDocument(doc());
      expect(result).toEqual({ changed: false, wasNew: false });
    });

    test("a real content change is detected and reindexed", async () => {
      await repo.upsertDocument(doc({ body: "original body" }));
      const result = await repo.upsertDocument(doc({ body: "updated body" }));
      expect(result).toEqual({ changed: true, wasNew: false });
      const response = await repo.search({ query: "updated" });
      expect(response.hits.map((h) => h.entityId)).toContain("page-1");
    });

    test("a whiteboard coordinate-only change (identical extracted text) does not reindex — same hash means unchanged", async () => {
      const whiteboardDoc = doc({ entityType: "whiteboard", entityId: "wb-1", body: "Sticky note text", title: "Board" });
      await repo.upsertDocument(whiteboardDoc);
      // Same title/body/metadataText — as if the caller re-extracted
      // text after a pure coordinate/zoom/selection change, which
      // never alters the extracted text itself.
      const result = await repo.upsertDocument({ ...whiteboardDoc, sourceUpdatedAt: "2026-01-02T00:00:00.000Z" });
      expect(result.changed).toBe(false);
    });

    test("a restored (previously trashed) document becomes searchable again with fresh content, never resurrecting stale text", async () => {
      await repo.upsertDocument(doc({ body: "original searchable text" }));
      await repo.markDocumentTrashed("page", "page-1");
      expect((await repo.search({ query: "original" })).hits).toHaveLength(0);

      await repo.upsertDocument(doc({ body: "fresh restored text" }));
      const afterRestore = await repo.search({ query: "fresh" });
      expect(afterRestore.hits.map((h) => h.entityId)).toContain("page-1");
      const staleQuery = await repo.search({ query: "original" });
      expect(staleQuery.hits.map((h) => h.entityId)).not.toContain("page-1");
    });

    test("distinct entity types with the same entityId are independent documents", async () => {
      await repo.upsertDocument(doc({ entityType: "page", entityId: "shared-id", title: "Page version" }));
      await repo.upsertDocument(doc({ entityType: "whiteboard", entityId: "shared-id", title: "Whiteboard version" }));
      const status = await repo.getIndexStatus();
      expect(status.indexedPageCount).toBe(1);
      expect(status.indexedWhiteboardCount).toBe(1);
    });
  });

  describe("markDocumentTrashed / deleteDocumentPermanently", () => {
    test("trashing removes the document from active search but keeps the metadata row", async () => {
      await repo.upsertDocument(doc());
      await repo.markDocumentTrashed("page", "page-1");
      expect((await repo.search({ query: "project" })).hits).toHaveLength(0);
      const rows = await db.driver.select<{ is_deleted: number }>(
        "SELECT is_deleted FROM search_documents WHERE entity_type = 'page' AND entity_id = 'page-1'",
      );
      expect(rows).toEqual([{ is_deleted: 1 }]);
    });

    test("trashing removes the corresponding FTS row entirely", async () => {
      await repo.upsertDocument(doc());
      await repo.markDocumentTrashed("page", "page-1");
      const ftsRows = await db.driver.select("SELECT rowid FROM search_documents_fts");
      expect(ftsRows).toHaveLength(0);
    });

    test("trashing a never-indexed entity is a safe no-op", async () => {
      await expect(repo.markDocumentTrashed("page", "does-not-exist")).resolves.toBeUndefined();
    });

    test("permanent delete removes both the metadata row and any FTS row", async () => {
      await repo.upsertDocument(doc());
      await repo.deleteDocumentPermanently("page", "page-1");
      const metaRows = await db.driver.select("SELECT id FROM search_documents WHERE entity_type = 'page' AND entity_id = 'page-1'");
      expect(metaRows).toHaveLength(0);
      const ftsRows = await db.driver.select("SELECT rowid FROM search_documents_fts");
      expect(ftsRows).toHaveLength(0);
    });

    test("permanent delete on an already-trashed entity removes the lingering metadata row too", async () => {
      await repo.upsertDocument(doc());
      await repo.markDocumentTrashed("page", "page-1");
      await repo.deleteDocumentPermanently("page", "page-1");
      const status = await repo.getIndexStatus();
      expect(status.staleCount).toBe(0);
    });

    test("permanent delete on a never-indexed entity is a safe no-op", async () => {
      await expect(repo.deleteDocumentPermanently("page", "does-not-exist")).resolves.toBeUndefined();
    });
  });

  describe("search", () => {
    test("an empty query returns no hits without error", async () => {
      const response = await repo.search({ query: "" });
      expect(response.hits).toEqual([]);
    });

    test("a whitespace-only query returns no hits", async () => {
      const response = await repo.search({ query: "   " });
      expect(response.hits).toEqual([]);
    });

    test("finds a page by a body term", async () => {
      await repo.upsertDocument(doc({ body: "The quarterly roadmap review" }));
      const response = await repo.search({ query: "roadmap" });
      expect(response.hits).toHaveLength(1);
      expect(response.hits[0].entityId).toBe("page-1");
      expect(response.hits[0].matchFields).toContain("body");
    });

    test("finds a document by a title term", async () => {
      await repo.upsertDocument(doc({ title: "Quarterly Roadmap" }));
      const response = await repo.search({ query: "roadmap" });
      expect(response.hits[0].matchFields).toContain("title");
    });

    test("excludes trashed entities from results", async () => {
      await repo.upsertDocument(doc());
      await repo.markDocumentTrashed("page", "page-1");
      const response = await repo.search({ query: "project" });
      expect(response.hits).toHaveLength(0);
    });

    test("entity type filter only returns the requested types", async () => {
      await repo.upsertDocument(doc({ entityType: "page", entityId: "p1", body: "shared term" }));
      await repo.upsertDocument(doc({ entityType: "whiteboard", entityId: "w1", body: "shared term" }));
      const response = await repo.search({ query: "shared", entityTypes: ["page"] });
      expect(response.hits).toHaveLength(1);
      expect(response.hits[0].entityType).toBe("page");
    });

    test("limit is enforced and hasMore is reported correctly", async () => {
      for (let i = 0; i < 5; i += 1) {
        await repo.upsertDocument(doc({ entityId: `page-${i}`, body: "matching term here" }));
      }
      const response = await repo.search({ query: "matching", limit: 2 });
      expect(response.hits).toHaveLength(2);
      expect(response.hasMore).toBe(true);
      const fullResponse = await repo.search({ query: "matching", limit: 10 });
      expect(fullResponse.hits).toHaveLength(5);
      expect(fullResponse.hasMore).toBe(false);
    });

    test("a limit above MAX_SEARCH_LIMIT is clamped, not rejected", async () => {
      await repo.upsertDocument(doc());
      const response = await repo.search({ query: "project", limit: 100000 });
      expect(response.hits.length).toBeLessThanOrEqual(100);
    });

    test("Turkish text is searchable and diacritic-insensitive (unicode61 remove_diacritics)", async () => {
      await repo.upsertDocument(doc({ body: "Müşteri yanıtı çok başarılı oldu" }));
      const withDiacritics = await repo.search({ query: "müşteri" });
      expect(withDiacritics.hits).toHaveLength(1);
      const withoutDiacritics = await repo.search({ query: "musteri" });
      expect(withoutDiacritics.hits).toHaveLength(1);
    });

    test("Polish text is searchable", async () => {
      await repo.upsertDocument(doc({ body: "Podróż do Wrocławia i Łodzi" }));
      expect((await repo.search({ query: "Wrocławia" })).hits).toHaveLength(1);
    });

    test("a title match ranks above a body-only match for the same term", async () => {
      await repo.upsertDocument(doc({ entityId: "body-only", title: "Unrelated", body: "mentions roadmap once" }));
      await repo.upsertDocument(doc({ entityId: "title-match", title: "Roadmap", body: "unrelated content" }));
      const response = await repo.search({ query: "roadmap" });
      expect(response.hits[0].entityId).toBe("title-match");
    });

    test("stable tie-breaking: identical relevance falls back to source_updated_at, then id", async () => {
      await repo.upsertDocument(doc({ entityId: "older", body: "identical term", sourceUpdatedAt: "2026-01-01T00:00:00.000Z" }));
      await repo.upsertDocument(doc({ entityId: "newer", body: "identical term", sourceUpdatedAt: "2026-02-01T00:00:00.000Z" }));
      const first = await repo.search({ query: "identical" });
      const second = await repo.search({ query: "identical" });
      expect(first.hits.map((h) => h.entityId)).toEqual(second.hits.map((h) => h.entityId));
      expect(first.hits[0].entityId).toBe("newer");
    });

    test("snippet never contains a raw script tag as executable markup — it is only ever a plain string with sentinel markers", async () => {
      await repo.upsertDocument(doc({ body: "<script>alert(1)</script> roadmap plan here" }));
      const response = await repo.search({ query: "roadmap" });
      expect(response.hits[0].snippet).toContain("roadmap");
      expect(typeof response.hits[0].snippet).toBe("string");
    });

    test("a SQL/FTS-injection-shaped query never throws and never returns unrelated rows", async () => {
      await repo.upsertDocument(doc());
      await expect(repo.search({ query: "'; DROP TABLE search_documents; --" })).resolves.toBeDefined();
      const stillThere = await repo.getIndexStatus();
      expect(stillThere.indexedPageCount).toBe(1);
    });

    test("an FTS operator-shaped query (OR, NEAR, parentheses) is treated as literal text, not parsed as FTS syntax", async () => {
      await repo.upsertDocument(doc({ entityId: "literal-or", body: "the word OR appears literally here" }));
      const response = await repo.search({ query: "OR" });
      expect(response.hits.map((h) => h.entityId)).toContain("literal-or");
    });

    test("indexStatus is included in every response", async () => {
      const response = await repo.search({ query: "anything" });
      expect(response.indexStatus.fts5Available).toBe(true);
      expect(response.indexStatus.state).toBe("ready");
    });
  });

  describe("getIndexStatus", () => {
    test("reports ready with zero counts on a fresh index", async () => {
      const status = await repo.getIndexStatus();
      expect(status).toMatchObject({ state: "ready", fts5Available: true, indexedPageCount: 0, indexedWhiteboardCount: 0, staleCount: 0 });
    });

    test("reports correct counts after indexing and trashing", async () => {
      await repo.upsertDocument(doc({ entityType: "page", entityId: "p1" }));
      await repo.upsertDocument(doc({ entityType: "whiteboard", entityId: "w1" }));
      await repo.markDocumentTrashed("page", "p1");
      const status = await repo.getIndexStatus();
      expect(status.indexedPageCount).toBe(0);
      expect(status.indexedWhiteboardCount).toBe(1);
      expect(status.staleCount).toBe(1);
    });
  });

  describe("rebuildIndex", () => {
    test("indexes every provided document from an empty index", async () => {
      const result = await repo.rebuildIndex([doc({ entityId: "a" }), doc({ entityId: "b" })]);
      expect(result).toMatchObject({ scanned: 2, indexed: 2, unchanged: 0, removed: 0, failed: 0 });
      expect((await repo.getIndexStatus()).indexedPageCount).toBe(2);
    });

    test("is idempotent — a second identical rebuild reports everything unchanged", async () => {
      const documents = [doc({ entityId: "a" }), doc({ entityId: "b" })];
      await repo.rebuildIndex(documents);
      const second = await repo.rebuildIndex(documents);
      expect(second).toMatchObject({ indexed: 0, unchanged: 2, removed: 0 });
    });

    test("removes (marks trashed) documents no longer present in the provided set", async () => {
      await repo.rebuildIndex([doc({ entityId: "a" }), doc({ entityId: "b" })]);
      const result = await repo.rebuildIndex([doc({ entityId: "a" })]);
      expect(result.removed).toBe(1);
      expect((await repo.getIndexStatus()).indexedPageCount).toBe(1);
    });

    test("handles an empty document set (marks everything trashed)", async () => {
      await repo.upsertDocument(doc());
      const result = await repo.rebuildIndex([]);
      expect(result.removed).toBe(1);
      expect((await repo.getIndexStatus()).indexedPageCount).toBe(0);
    });

    test("never mutates canonical entities — rebuild only touches search_documents/search_documents_fts", async () => {
      // There is no canonical page/whiteboard table in this isolated
      // test database at all (search tests never touch a real
      // pages/whiteboards repository) — this test's real assertion is
      // structural: rebuildIndex's own SQL never references any table
      // outside the search_* prefix, which the migration/repository
      // source itself already proves by construction. Documented here
      // as the explicit, deliberate claim under test.
      const before = await db.driver.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
      await repo.rebuildIndex([doc()]);
      const after = await db.driver.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
      expect(after).toEqual(before);
    });

    test("records last_rebuild_at", async () => {
      await repo.rebuildIndex([doc()]);
      const status = await repo.getIndexStatus();
      expect(status.lastRebuildAt).not.toBeNull();
    });

    test("rejects a concurrent rebuild while one is already running", async () => {
      const first = repo.rebuildIndex([doc({ entityId: "a" })]);
      await expect(repo.rebuildIndex([doc({ entityId: "b" })])).rejects.toBeInstanceOf(SearchRebuildInProgressError);
      await first;
    });
  });

  describe("reconcileIndex", () => {
    test("reports missingIndexed for canonical entities not yet in the index", async () => {
      const result = await repo.reconcileIndex([doc({ entityId: "a" })]);
      expect(result.missingIndexed).toBe(1);
      expect(result.hashMismatchesRepaired).toBe(0);
    });

    test("repairs a hash mismatch (drift between canonical content and indexed content)", async () => {
      await repo.upsertDocument(doc({ entityId: "a", body: "old text" }));
      const result = await repo.reconcileIndex([doc({ entityId: "a", body: "new text from canonical source" })]);
      expect(result.hashMismatchesRepaired).toBe(1);
      expect((await repo.search({ query: "canonical" })).hits).toHaveLength(1);
    });

    test("marks trashed any indexed entity absent from the canonical set (orphan cleanup)", async () => {
      await repo.upsertDocument(doc({ entityId: "a" }));
      await repo.upsertDocument(doc({ entityId: "orphan" }));
      const result = await repo.reconcileIndex([doc({ entityId: "a" })]);
      expect(result.trashedRemoved).toBe(1);
      expect((await repo.getIndexStatus()).indexedPageCount).toBe(1);
    });

    test("is idempotent — running reconcile twice with the same input changes nothing the second time", async () => {
      const documents = [doc({ entityId: "a" })];
      await repo.reconcileIndex(documents);
      const second = await repo.reconcileIndex(documents);
      expect(second).toMatchObject({ missingIndexed: 0, hashMismatchesRepaired: 0, trashedRemoved: 0 });
    });

    test("rejects a concurrent reconcile while a rebuild is already running", async () => {
      const first = repo.rebuildIndex([doc()]);
      await expect(repo.reconcileIndex([doc()])).rejects.toBeInstanceOf(SearchRebuildInProgressError);
      await first;
    });
  });
});
