import type { SqlDriver } from "../db/sqlDriver";
import { generateId, nowIso } from "../domain/common";
import { AppError, DatabaseError, WhiteboardNotFoundError } from "../domain/errors";
import {
  DEFAULT_WHITEBOARD_TITLE,
  EMPTY_SCENE_JSON,
  rowToWhiteboard,
  rowToWhiteboardFile,
  rowToWhiteboardRevision,
  whiteboardFileRowSchema,
  whiteboardRevisionRowSchema,
  whiteboardRowSchema,
  type Whiteboard,
  type WhiteboardFile,
  type WhiteboardRevision,
  type WhiteboardRevisionSource,
} from "../domain/whiteboard";

export interface WhiteboardRepository {
  /** Newest-updated first, excluding trashed. */
  listWhiteboards(): Promise<Whiteboard[]>;
  listFavoriteWhiteboards(): Promise<Whiteboard[]>;
  /** Most-recently-trashed first. */
  listTrashedWhiteboards(): Promise<Whiteboard[]>;
  createWhiteboard(title?: string, sceneJson?: string): Promise<Whiteboard>;
  getWhiteboardById(id: string): Promise<Whiteboard>;
  renameWhiteboard(id: string, title: string): Promise<Whiteboard>;
  /**
   * Persists `sceneJson` as the whiteboard's current content. Only
   * writes (and only updates `updated_at`) when `sceneHash` differs
   * from the stored one — callers (the autosave hook) still call this
   * on every debounce tick, but an unchanged scene never touches the
   * database. Never creates a revision by itself — see
   * `createAutomaticRevisionIfDue`/`createManualRevision`.
   */
  saveWhiteboardScene(id: string, sceneJson: string, sceneHash: string): Promise<Whiteboard>;
  setFavorite(id: string, isFavorite: boolean): Promise<Whiteboard>;
  moveToTrash(id: string): Promise<Whiteboard>;
  restoreFromTrash(id: string): Promise<Whiteboard>;
  /** Permanently deletes a trashed whiteboard and its revisions (cascades). Only ever callable on an already-trashed whiteboard. */
  deletePermanently(id: string): Promise<void>;
  /** Creates a named, permanent revision snapshot of the whiteboard's current scene. */
  createManualRevision(id: string, label: string): Promise<WhiteboardRevision>;
  /**
   * Creates an automatic revision only if the current scene differs
   * from the most recent automatic revision's hash AND at least
   * `minIntervalMs` has elapsed since that revision — see
   * docs/WHITEBOARD_ARCHITECTURE.md "Automatic Revision Policy".
   */
  createAutomaticRevisionIfDue(id: string, minIntervalMs: number): Promise<WhiteboardRevision | null>;
  listRevisions(whiteboardId: string): Promise<WhiteboardRevision[]>;
  /**
   * Records (or, keyed on `(whiteboardId, fileId)`, replaces) the mapping
   * from one of Excalidraw's own per-scene file ids to the physical file
   * already written to disk by the shared attachment-import command —
   * see docs/WHITEBOARD_ARCHITECTURE.md "Local Images".
   */
  saveWhiteboardFile(input: {
    whiteboardId: string;
    fileId: string;
    relativePath: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    width: number;
    height: number;
  }): Promise<WhiteboardFile>;
  listWhiteboardFiles(whiteboardId: string): Promise<WhiteboardFile[]>;
  /**
   * Records that a page's block embeds this whiteboard — a reverse
   * index only (the block's own `whiteboardId` prop, stored in
   * `page_contents.content_json`, is what actually drives rendering);
   * see `page_whiteboards` in migration 0007 and
   * docs/WHITEBOARD_ARCHITECTURE.md "Embedded Whiteboard Block".
   */
  linkPageWhiteboard(pageId: string, blockId: string, whiteboardId: string): Promise<void>;
  /**
   * Overwrites the whiteboard's cached thumbnail (a small PNG data URL —
   * see docs/WHITEBOARD_ARCHITECTURE.md "Thumbnails"). Deliberately does
   * not bump `updated_at` — this is a derived cache artifact, not a
   * content change the "recently updated" sort should react to.
   */
  saveWhiteboardThumbnail(id: string, thumbnailDataUrl: string): Promise<void>;

  /** User-saved templates (Phase 12) — see docs/USER_WHITEBOARD_TEMPLATES.md. Newest-updated first, excluding trashed. */
  listUserTemplates(): Promise<Whiteboard[]>;
  /**
   * Creates a **new** whiteboard row (`is_template = 1`) from
   * `sceneJson` — never mutates the source whiteboard. `sceneJson` is
   * whatever the caller decided to save (already stripped of page
   * links/local images if the user chose "Remove" in the privacy
   * prompt — see `templatePrivacyScan.ts`). If `duplicateFilesFrom` is
   * given, every `whiteboard_files` row for that whiteboard id is
   * copied to the new template's id (same `relative_path` — the
   * underlying attachment file is content-addressed and immutable, so
   * multiple whiteboard/template rows can safely reference it without
   * copying bytes).
   */
  saveWhiteboardAsTemplate(input: {
    title: string;
    description: string | null;
    category: string | null;
    sceneJson: string;
    duplicateFilesFrom: string | null;
  }): Promise<Whiteboard>;
  /** Updates a template's own metadata — never touches `scene_json`. Throws if `id` is not a template. */
  updateTemplateMetadata(
    id: string,
    input: { title: string; description: string | null; category: string | null },
  ): Promise<Whiteboard>;
  /** Deep-copies a template (scene + `whiteboard_files` rows) into a new template row titled "<title> copy". */
  duplicateTemplate(id: string): Promise<Whiteboard>;
  /** Permanently deletes a template and its `whiteboard_files` rows. Templates have no Trash step — deletion is immediate, gated only by a UI confirmation dialog. Throws if `id` is not a template. */
  deleteTemplatePermanently(id: string): Promise<void>;
  /** Creates a brand-new ordinary whiteboard (`is_template = 0`) from a template's current scene — the "Use this template" action. Never mutates the template. */
  createWhiteboardFromTemplate(templateId: string, title?: string): Promise<Whiteboard>;
}

async function withErrorWrapping<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new DatabaseError("Unexpected database error", { cause: error });
  }
}

function parseWhiteboardRow(row: unknown): Whiteboard {
  const result = whiteboardRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed whiteboard row", { cause: result.error });
  }
  return rowToWhiteboard(result.data);
}

function parseRevisionRow(row: unknown): WhiteboardRevision {
  const result = whiteboardRevisionRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed whiteboard revision row", { cause: result.error });
  }
  return rowToWhiteboardRevision(result.data);
}

function parseWhiteboardFileRow(row: unknown): WhiteboardFile {
  const result = whiteboardFileRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed whiteboard file row", { cause: result.error });
  }
  return rowToWhiteboardFile(result.data);
}

async function getWhiteboardRowOrThrow(driver: SqlDriver, id: string): Promise<unknown> {
  const rows = await driver.select<unknown>("SELECT * FROM whiteboards WHERE id = ?", [id]);
  const row = rows[0];
  if (!row) throw new WhiteboardNotFoundError(id);
  return row;
}

async function insertRevision(
  driver: SqlDriver,
  whiteboardId: string,
  sceneJson: string,
  sceneHash: string,
  source: WhiteboardRevisionSource,
  label: string | null,
): Promise<WhiteboardRevision> {
  const id = generateId();
  const now = nowIso();
  await driver.execute(
    `INSERT INTO whiteboard_revisions (id, whiteboard_id, scene_json, scene_hash, source, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, whiteboardId, sceneJson, sceneHash, source, label, now],
  );
  return parseRevisionRow({
    id,
    whiteboard_id: whiteboardId,
    scene_json: sceneJson,
    scene_hash: sceneHash,
    source,
    label,
    created_at: now,
  });
}

async function copyWhiteboardFiles(
  driver: SqlDriver,
  fromWhiteboardId: string,
  toWhiteboardId: string,
): Promise<void> {
  const rows = await driver.select<unknown>("SELECT * FROM whiteboard_files WHERE whiteboard_id = ?", [
    fromWhiteboardId,
  ]);
  const files = rows.map(parseWhiteboardFileRow);
  const now = nowIso();
  for (const file of files) {
    await driver.execute(
      `INSERT INTO whiteboard_files
         (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        toWhiteboardId,
        file.fileId,
        file.relativePath,
        file.mimeType,
        file.sizeBytes,
        file.sha256,
        file.width,
        file.height,
        now,
      ],
    );
  }
}

export function createWhiteboardRepository(driver: SqlDriver): WhiteboardRepository {
  return {
    listWhiteboards: () =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboards WHERE trashed_at IS NULL AND is_template = 0 ORDER BY updated_at DESC, rowid DESC",
        );
        return rows.map(parseWhiteboardRow);
      }),

    listFavoriteWhiteboards: () =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboards WHERE trashed_at IS NULL AND is_favorite = 1 ORDER BY updated_at DESC, rowid DESC",
        );
        return rows.map(parseWhiteboardRow);
      }),

    listTrashedWhiteboards: () =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboards WHERE trashed_at IS NOT NULL ORDER BY trashed_at DESC, rowid DESC",
        );
        return rows.map(parseWhiteboardRow);
      }),

    createWhiteboard: (title, sceneJson) =>
      withErrorWrapping(async () => {
        const id = generateId();
        const now = nowIso();
        const finalTitle = title ?? DEFAULT_WHITEBOARD_TITLE;
        const finalScene = sceneJson ?? EMPTY_SCENE_JSON;
        const sceneHash = await computeSceneHash(finalScene);
        await driver.execute(
          `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, template_description, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, ?, ?, NULL)`,
          [id, finalTitle, finalScene, sceneHash, now, now],
        );
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    getWhiteboardById: (id) =>
      withErrorWrapping(async () => parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id))),

    renameWhiteboard: (id, title) =>
      withErrorWrapping(async () => {
        await getWhiteboardRowOrThrow(driver, id);
        const now = nowIso();
        await driver.execute("UPDATE whiteboards SET title = ?, updated_at = ? WHERE id = ?", [
          title,
          now,
          id,
        ]);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    saveWhiteboardScene: (id, sceneJson, sceneHash) =>
      withErrorWrapping(async () => {
        const existing = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        if (existing.sceneHash === sceneHash) {
          return existing; // unchanged — no write, matches docs/WHITEBOARD_ARCHITECTURE.md "no save on every pointer event"
        }
        const now = nowIso();
        await driver.execute(
          "UPDATE whiteboards SET scene_json = ?, scene_hash = ?, updated_at = ? WHERE id = ?",
          [sceneJson, sceneHash, now, id],
        );
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    setFavorite: (id, isFavorite) =>
      withErrorWrapping(async () => {
        await getWhiteboardRowOrThrow(driver, id);
        const now = nowIso();
        await driver.execute("UPDATE whiteboards SET is_favorite = ?, updated_at = ? WHERE id = ?", [
          isFavorite ? 1 : 0,
          now,
          id,
        ]);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    moveToTrash: (id) =>
      withErrorWrapping(async () => {
        await getWhiteboardRowOrThrow(driver, id);
        const now = nowIso();
        await driver.execute("UPDATE whiteboards SET trashed_at = ?, updated_at = ? WHERE id = ?", [
          now,
          now,
          id,
        ]);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    restoreFromTrash: (id) =>
      withErrorWrapping(async () => {
        await getWhiteboardRowOrThrow(driver, id);
        const now = nowIso();
        await driver.execute("UPDATE whiteboards SET trashed_at = NULL, updated_at = ? WHERE id = ?", [
          now,
          id,
        ]);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    deletePermanently: (id) =>
      withErrorWrapping(async () => {
        const existing = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        if (!existing.trashedAt) {
          throw new DatabaseError("Refusing to permanently delete a whiteboard that is not trashed");
        }
        await driver.execute("DELETE FROM whiteboards WHERE id = ?", [id]);
      }),

    createManualRevision: (id, label) =>
      withErrorWrapping(async () => {
        const whiteboard = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        return insertRevision(driver, id, whiteboard.sceneJson, whiteboard.sceneHash, "manual", label);
      }),

    createAutomaticRevisionIfDue: (id, minIntervalMs) =>
      withErrorWrapping(async () => {
        const whiteboard = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        const mostRecentRows = await driver.select<unknown>(
          "SELECT * FROM whiteboard_revisions WHERE whiteboard_id = ? AND source = 'automatic' ORDER BY created_at DESC LIMIT 1",
          [id],
        );
        const mostRecent = mostRecentRows[0] ? parseRevisionRow(mostRecentRows[0]) : null;
        if (mostRecent) {
          if (mostRecent.sceneHash === whiteboard.sceneHash) return null;
          const elapsed = Date.now() - new Date(mostRecent.createdAt).getTime();
          if (elapsed < minIntervalMs) return null;
        }
        return insertRevision(driver, id, whiteboard.sceneJson, whiteboard.sceneHash, "automatic", null);
      }),

    listRevisions: (whiteboardId) =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboard_revisions WHERE whiteboard_id = ? ORDER BY created_at DESC",
          [whiteboardId],
        );
        return rows.map(parseRevisionRow);
      }),

    saveWhiteboardFile: (input) =>
      withErrorWrapping(async () => {
        const now = nowIso();
        await driver.execute(
          `INSERT INTO whiteboard_files
             (whiteboard_id, file_id, relative_path, mime_type, size_bytes, sha256, width, height, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (whiteboard_id, file_id) DO UPDATE SET
             relative_path = excluded.relative_path,
             mime_type = excluded.mime_type,
             size_bytes = excluded.size_bytes,
             sha256 = excluded.sha256,
             width = excluded.width,
             height = excluded.height`,
          [
            input.whiteboardId,
            input.fileId,
            input.relativePath,
            input.mimeType,
            input.sizeBytes,
            input.sha256,
            input.width,
            input.height,
            now,
          ],
        );
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboard_files WHERE whiteboard_id = ? AND file_id = ?",
          [input.whiteboardId, input.fileId],
        );
        return parseWhiteboardFileRow(rows[0]);
      }),

    listWhiteboardFiles: (whiteboardId) =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboard_files WHERE whiteboard_id = ?",
          [whiteboardId],
        );
        return rows.map(parseWhiteboardFileRow);
      }),

    linkPageWhiteboard: (pageId, blockId, whiteboardId) =>
      withErrorWrapping(async () => {
        const now = nowIso();
        await driver.execute(
          `INSERT INTO page_whiteboards (page_id, block_id, whiteboard_id, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (page_id, block_id) DO UPDATE SET whiteboard_id = excluded.whiteboard_id`,
          [pageId, blockId, whiteboardId, now],
        );
      }),

    saveWhiteboardThumbnail: (id, thumbnailDataUrl) =>
      withErrorWrapping(async () => {
        await getWhiteboardRowOrThrow(driver, id);
        await driver.execute("UPDATE whiteboards SET thumbnail_data_url = ? WHERE id = ?", [
          thumbnailDataUrl,
          id,
        ]);
      }),

    listUserTemplates: () =>
      withErrorWrapping(async () => {
        const rows = await driver.select<unknown>(
          "SELECT * FROM whiteboards WHERE trashed_at IS NULL AND is_template = 1 ORDER BY updated_at DESC, rowid DESC",
        );
        return rows.map(parseWhiteboardRow);
      }),

    saveWhiteboardAsTemplate: (input) =>
      withErrorWrapping(async () => {
        const id = generateId();
        const now = nowIso();
        const sceneHash = await computeSceneHash(input.sceneJson);
        await driver.execute(
          `INSERT INTO whiteboards
             (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, template_description, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?, ?, NULL)`,
          [id, input.title, input.sceneJson, sceneHash, input.category, input.description, now, now],
        );
        if (input.duplicateFilesFrom) {
          await copyWhiteboardFiles(driver, input.duplicateFilesFrom, id);
        }
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    updateTemplateMetadata: (id, input) =>
      withErrorWrapping(async () => {
        const existing = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        if (!existing.isTemplate) {
          throw new DatabaseError("Refusing to update template metadata on a non-template whiteboard");
        }
        const now = nowIso();
        await driver.execute(
          "UPDATE whiteboards SET title = ?, template_category = ?, template_description = ?, updated_at = ? WHERE id = ?",
          [input.title, input.category, input.description, now, id],
        );
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
      }),

    duplicateTemplate: (id) =>
      withErrorWrapping(async () => {
        const source = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        if (!source.isTemplate) {
          throw new DatabaseError("Refusing to duplicate a non-template whiteboard as a template");
        }
        const newId = generateId();
        const now = nowIso();
        await driver.execute(
          `INSERT INTO whiteboards
             (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, template_description, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?, ?, NULL)`,
          [
            newId,
            `${source.title} copy`,
            source.sceneJson,
            source.sceneHash,
            source.templateCategory,
            source.templateDescription,
            now,
            now,
          ],
        );
        await copyWhiteboardFiles(driver, id, newId);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, newId));
      }),

    deleteTemplatePermanently: (id) =>
      withErrorWrapping(async () => {
        const existing = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, id));
        if (!existing.isTemplate) {
          throw new DatabaseError("Refusing to delete a non-template whiteboard via deleteTemplatePermanently");
        }
        await driver.execute("DELETE FROM whiteboards WHERE id = ?", [id]);
      }),

    createWhiteboardFromTemplate: (templateId, title) =>
      withErrorWrapping(async () => {
        const template = parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, templateId));
        if (!template.isTemplate) {
          throw new DatabaseError("Refusing to create a whiteboard from a non-template whiteboard");
        }
        const newId = generateId();
        const now = nowIso();
        await driver.execute(
          `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, template_description, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, ?, ?, NULL)`,
          [newId, title ?? template.title, template.sceneJson, template.sceneHash, now, now],
        );
        await copyWhiteboardFiles(driver, templateId, newId);
        return parseWhiteboardRow(await getWhiteboardRowOrThrow(driver, newId));
      }),
  };
}

async function computeSceneHash(sceneJson: string): Promise<string> {
  const bytes = new TextEncoder().encode(sceneJson);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
