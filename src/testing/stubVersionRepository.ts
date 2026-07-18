import type { VersionRepository } from "../repositories/versionRepository";

/** Mirrors `createStubRepository` (see `stubRepository.ts`) for {@link VersionRepository}. */
export function createStubVersionRepository(
  overrides: Partial<VersionRepository> = {},
): VersionRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub version repository: ${name} was called without an override`);
    };

  return {
    listVersions: overrides.listVersions ?? notImplemented("listVersions"),
    savePageContentVersioned:
      overrides.savePageContentVersioned ?? notImplemented("savePageContentVersioned"),
    createManualVersion: overrides.createManualVersion ?? notImplemented("createManualVersion"),
    restorePageVersion: overrides.restorePageVersion ?? notImplemented("restorePageVersion"),
  };
}
