import type { AttachmentRepository } from "../repositories/attachmentRepository";

/** Mirrors `createStubRepository` (see `stubRepository.ts`) for {@link AttachmentRepository}. */
export function createStubAttachmentRepository(
  overrides: Partial<AttachmentRepository> = {},
): AttachmentRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub attachment repository: ${name} was called without an override`);
    };

  return {
    createAttachment: overrides.createAttachment ?? notImplemented("createAttachment"),
    getAttachmentById: overrides.getAttachmentById ?? notImplemented("getAttachmentById"),
    listAttachmentsForPage:
      overrides.listAttachmentsForPage ?? notImplemented("listAttachmentsForPage"),
  };
}
