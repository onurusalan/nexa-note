import type { SqlDriver } from "../db/sqlDriver";
import { generateId, nowIso } from "../domain/common";
import { AppError, DatabaseError, WhiteboardNotFoundError } from "../domain/errors";
import {
  DEFAULT_WHITEBOARD_TITLE,
  EMPTY_SCENE_JSON,
  rowToWhiteboard,
  rowToWhiteboardRevision,
  whiteboardRevisionRowSchema,
  whiteboardRowSchema,
  type Whiteboard,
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
          `INSERT INTO whiteboards (id, title, scene_json, scene_hash, is_favorite, is_template, template_category, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, 0, 0, NULL, ?, ?, NULL)`,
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
  };
}

async function computeSceneHash(sceneJson: string): Promise<string> {
  const bytes = new TextEncoder().encode(sceneJson);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
