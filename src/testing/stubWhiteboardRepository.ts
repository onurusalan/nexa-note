import type { WhiteboardRepository } from "../repositories/whiteboardRepository";

/** Mirrors `createStubTranscriptRepository` for {@link WhiteboardRepository}. */
export function createStubWhiteboardRepository(
  overrides: Partial<WhiteboardRepository> = {},
): WhiteboardRepository {
  const notImplemented =
    (name: string) =>
    (): never => {
      throw new Error(`stub whiteboard repository: ${name} was called without an override`);
    };

  return {
    listWhiteboards: overrides.listWhiteboards ?? notImplemented("listWhiteboards"),
    listFavoriteWhiteboards:
      overrides.listFavoriteWhiteboards ?? notImplemented("listFavoriteWhiteboards"),
    listTrashedWhiteboards:
      overrides.listTrashedWhiteboards ?? notImplemented("listTrashedWhiteboards"),
    createWhiteboard: overrides.createWhiteboard ?? notImplemented("createWhiteboard"),
    getWhiteboardById: overrides.getWhiteboardById ?? notImplemented("getWhiteboardById"),
    renameWhiteboard: overrides.renameWhiteboard ?? notImplemented("renameWhiteboard"),
    saveWhiteboardScene: overrides.saveWhiteboardScene ?? notImplemented("saveWhiteboardScene"),
    setFavorite: overrides.setFavorite ?? notImplemented("setFavorite"),
    moveToTrash: overrides.moveToTrash ?? notImplemented("moveToTrash"),
    restoreFromTrash: overrides.restoreFromTrash ?? notImplemented("restoreFromTrash"),
    deletePermanently: overrides.deletePermanently ?? notImplemented("deletePermanently"),
    createManualRevision: overrides.createManualRevision ?? notImplemented("createManualRevision"),
    createAutomaticRevisionIfDue:
      overrides.createAutomaticRevisionIfDue ?? notImplemented("createAutomaticRevisionIfDue"),
    listRevisions: overrides.listRevisions ?? notImplemented("listRevisions"),
    saveWhiteboardFile: overrides.saveWhiteboardFile ?? notImplemented("saveWhiteboardFile"),
    listWhiteboardFiles:
      overrides.listWhiteboardFiles ?? (() => Promise.resolve([])),
    linkPageWhiteboard: overrides.linkPageWhiteboard ?? (() => Promise.resolve()),
    saveWhiteboardThumbnail:
      overrides.saveWhiteboardThumbnail ?? notImplemented("saveWhiteboardThumbnail"),
    listUserTemplates: overrides.listUserTemplates ?? notImplemented("listUserTemplates"),
    saveWhiteboardAsTemplate:
      overrides.saveWhiteboardAsTemplate ?? notImplemented("saveWhiteboardAsTemplate"),
    updateTemplateMetadata:
      overrides.updateTemplateMetadata ?? notImplemented("updateTemplateMetadata"),
    duplicateTemplate: overrides.duplicateTemplate ?? notImplemented("duplicateTemplate"),
    deleteTemplatePermanently:
      overrides.deleteTemplatePermanently ?? notImplemented("deleteTemplatePermanently"),
    createWhiteboardFromTemplate:
      overrides.createWhiteboardFromTemplate ?? notImplemented("createWhiteboardFromTemplate"),
  };
}
