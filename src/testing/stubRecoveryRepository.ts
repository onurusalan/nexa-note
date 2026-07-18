import type { RecoveryRepository } from "../repositories/recoveryRepository";

/** Mirrors `createStubRepository` (see `stubRepository.ts`) for {@link RecoveryRepository}. */
export function createStubRecoveryRepository(
  overrides: Partial<RecoveryRepository> = {},
): RecoveryRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub recovery repository: ${name} was called without an override`);
    };

  return {
    getDraft: overrides.getDraft ?? notImplemented("getDraft"),
    upsertDraft: overrides.upsertDraft ?? notImplemented("upsertDraft"),
    discardDraft: overrides.discardDraft ?? notImplemented("discardDraft"),
    restoreDraft: overrides.restoreDraft ?? notImplemented("restoreDraft"),
  };
}
