import type { SearchRepository } from "../repositories/searchRepository";

/** Mirrors `createStubWhiteboardRepository` for {@link SearchRepository}. */
export function createStubSearchRepository(overrides: Partial<SearchRepository> = {}): SearchRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub search repository: ${name} was called without an override`);
    };

  return {
    upsertDocument: overrides.upsertDocument ?? notImplemented("upsertDocument"),
    markDocumentTrashed: overrides.markDocumentTrashed ?? notImplemented("markDocumentTrashed"),
    deleteDocumentPermanently: overrides.deleteDocumentPermanently ?? notImplemented("deleteDocumentPermanently"),
    search: overrides.search ?? notImplemented("search"),
    rebuildIndex: overrides.rebuildIndex ?? notImplemented("rebuildIndex"),
    reconcileIndex: overrides.reconcileIndex ?? notImplemented("reconcileIndex"),
    getIndexStatus: overrides.getIndexStatus ?? notImplemented("getIndexStatus"),
  };
}
