import type { PageRepository } from "../repositories/pageRepository";

/**
 * A `PageRepository` where every method throws unless overridden. Useful
 * for narrow component tests that only exercise one or two operations
 * (e.g. a forced loading/error state) and shouldn't need a real database.
 * For anything exercising real query/mutation behavior, prefer
 * {@link ../testing/createTestRepository.createTestRepository} instead.
 */
export function createStubRepository(overrides: Partial<PageRepository> = {}): PageRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub repository: ${name} was called without an override`);
    };

  return {
    createPage: overrides.createPage ?? notImplemented("createPage"),
    getPageById: overrides.getPageById ?? notImplemented("getPageById"),
    listPages: overrides.listPages ?? notImplemented("listPages"),
    listRootPages: overrides.listRootPages ?? notImplemented("listRootPages"),
    listChildren: overrides.listChildren ?? notImplemented("listChildren"),
    renamePage: overrides.renamePage ?? notImplemented("renamePage"),
    movePage: overrides.movePage ?? notImplemented("movePage"),
    movePageToTrash: overrides.movePageToTrash ?? notImplemented("movePageToTrash"),
    restorePage: overrides.restorePage ?? notImplemented("restorePage"),
    addFavorite: overrides.addFavorite ?? notImplemented("addFavorite"),
    removeFavorite: overrides.removeFavorite ?? notImplemented("removeFavorite"),
    listFavorites: overrides.listFavorites ?? notImplemented("listFavorites"),
    isFavorite: overrides.isFavorite ?? notImplemented("isFavorite"),
    recordRecentPage: overrides.recordRecentPage ?? notImplemented("recordRecentPage"),
    listRecentPages: overrides.listRecentPages ?? notImplemented("listRecentPages"),
    getPageTree: overrides.getPageTree ?? notImplemented("getPageTree"),
    listTrashedPages: overrides.listTrashedPages ?? notImplemented("listTrashedPages"),
    getPageContent: overrides.getPageContent ?? notImplemented("getPageContent"),
    savePageContent: overrides.savePageContent ?? notImplemented("savePageContent"),
  };
}
