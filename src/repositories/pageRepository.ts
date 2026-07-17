import type { SqlDriver } from "../db/sqlDriver";
import { withTransaction } from "../db/transaction";
import { generateId, nowIso, uuidSchema } from "../domain/common";
import {
  AppError,
  ContentNotFoundError,
  CycleDetectedError,
  DatabaseError,
  InvalidParentError,
  PageNotFoundError,
  PageTrashedError,
  ParentNotFoundError,
  ValidationError,
} from "../domain/errors";
import {
  DEFAULT_RECENT_PAGES_LIMIT,
  EMPTY_PAGE_CONTENT_JSON,
  PAGE_CONTENT_SCHEMA_VERSION,
  type CreatePageInput,
  type Favorite,
  type MovePageInput,
  type Page,
  type PageRow,
  type PageTreeNode,
  type RecentPage,
  type RenamePageInput,
  favoriteRowSchema,
  pageRowSchema,
  pageTitleSchema,
  recentPagesLimitSchema,
  rowToFavorite,
  rowToPage,
} from "../domain/page";
import {
  pageContentRowSchema,
  type PageContent,
  type PageContentRow,
  type SavePageContentInput,
  type SavePageContentResult,
} from "../domain/pageContent";
import { extractPlainText, parseStoredContent, serializeBlocks } from "../lib/pageContentCodec";

/**
 * Recursive CTE selecting a page and all of its descendants' ids (including
 * itself). Reused for cascading Trash/restore, per the "parent and
 * descendants are trashed/restored together" policy documented in
 * docs/DATABASE_SCHEMA.md and docs/PHASE_1_PLAN.md.
 */
const DESCENDANTS_CTE = `WITH RECURSIVE descendants(id) AS (
  SELECT id FROM pages WHERE id = ?
  UNION ALL
  SELECT p.id FROM pages p JOIN descendants d ON p.parent_id = d.id
)`;

export interface PageRepository {
  createPage(input: CreatePageInput): Promise<Page>;
  getPageById(id: string): Promise<Page>;
  listPages(): Promise<Page[]>;
  listRootPages(): Promise<Page[]>;
  listChildren(parentId: string): Promise<Page[]>;
  renamePage(input: RenamePageInput): Promise<Page>;
  movePage(input: MovePageInput): Promise<Page>;
  movePageToTrash(id: string): Promise<Page>;
  restorePage(id: string): Promise<Page>;
  addFavorite(pageId: string): Promise<Favorite>;
  removeFavorite(pageId: string): Promise<void>;
  listFavorites(): Promise<Page[]>;
  /** True if `pageId` currently has a `favorites` row. Does not require the page to exist — a bogus/unknown id simply returns `false`. */
  isFavorite(pageId: string): Promise<boolean>;
  recordRecentPage(pageId: string): Promise<RecentPage>;
  listRecentPages(limit?: number): Promise<Page[]>;
  getPageTree(): Promise<PageTreeNode[]>;
  /** Flat list of trashed pages (deterministic order: most recently trashed first). See docs/DATABASE_SCHEMA.md "Trash display strategy" for how callers turn this into a root/descendant tree. */
  listTrashedPages(): Promise<Page[]>;
  /**
   * Loads and validates a page's body content. Throws {@link PageNotFoundError}
   * if the page doesn't exist, {@link ContentNotFoundError} if (defensively)
   * its `page_contents` row is missing, {@link InvalidContentError} if the
   * stored JSON is malformed, or {@link UnsupportedSchemaVersionError} if it
   * was written by a newer app version. Does not reject trashed pages —
   * viewing/recovering trashed content is allowed; only {@link savePageContent}
   * rejects trashed pages. See docs/EDITOR_ARCHITECTURE.md "Content Loading Flow".
   */
  getPageContent(pageId: string): Promise<PageContent>;
  /**
   * Persists new body content for a page in a single `UPDATE` statement
   * (see migration 0002's trigger for how `pages.updated_at` stays in sync
   * without a second statement). `plainText` is derived server-side from
   * `input.blocks`, never taken from the caller. Throws
   * {@link PageNotFoundError} for an unknown page and {@link PageTrashedError}
   * for a trashed one.
   */
  savePageContent(input: SavePageContentInput): Promise<SavePageContentResult>;
}

function validateTitle(rawTitle: string): string {
  const result = pageTitleSchema.safeParse(rawTitle);
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? "Invalid title");
  }
  return result.data;
}

function parsePageRow(row: unknown): PageRow {
  const result = pageRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page row returned by the database", {
      cause: result.error,
    });
  }
  return result.data;
}

async function fetchPageRow(driver: SqlDriver, id: string): Promise<PageRow | undefined> {
  const rows = await driver.select<unknown>("SELECT * FROM pages WHERE id = ?", [id]);
  const row = rows[0];
  return row === undefined ? undefined : parsePageRow(row);
}

async function requirePageRow(driver: SqlDriver, id: string): Promise<PageRow> {
  const row = await fetchPageRow(driver, id);
  if (!row) throw new PageNotFoundError(id);
  return row;
}

async function requirePage(driver: SqlDriver, id: string): Promise<Page> {
  return rowToPage(await requirePageRow(driver, id));
}

/** Assigns the next stable position among siblings sharing `parentId` (append-at-end; see docs/PHASE_1_PLAN.md sibling-ordering note). */
async function nextSiblingPosition(driver: SqlDriver, parentId: string | null): Promise<number> {
  const rows = await driver.select<{ next_position: number }>(
    "SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM pages WHERE parent_id IS ?",
    [parentId],
  );
  return rows[0]?.next_position ?? 0;
}

async function createPageImpl(driver: SqlDriver, input: CreatePageInput): Promise<Page> {
  const title = validateTitle(input.title);
  const parentId = input.parentId ?? null;

  return withTransaction(driver, async () => {
    if (parentId !== null) {
      const parentRow = await fetchPageRow(driver, parentId);
      if (!parentRow) throw new ParentNotFoundError(parentId);
      if (parentRow.is_trashed === 1) {
        throw new InvalidParentError(parentId, "cannot create a page under a trashed parent");
      }
    }

    const id = generateId();
    const now = nowIso();
    const position = await nextSiblingPosition(driver, parentId);

    await driver.execute(
      `INSERT INTO pages (id, parent_id, title, icon, position, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      [id, parentId, title, input.icon ?? null, position, now, now],
    );
    await driver.execute(
      `INSERT INTO page_contents (page_id, schema_version, content_json, plain_text, updated_at)
       VALUES (?, ?, ?, '', ?)`,
      [id, PAGE_CONTENT_SCHEMA_VERSION, EMPTY_PAGE_CONTENT_JSON, now],
    );

    return requirePage(driver, id);
  });
}

async function getPageByIdImpl(driver: SqlDriver, id: string): Promise<Page> {
  return requirePage(driver, id);
}

async function listPagesImpl(driver: SqlDriver): Promise<Page[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM pages WHERE is_trashed = 0 ORDER BY parent_id, position",
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function listRootPagesImpl(driver: SqlDriver): Promise<Page[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM pages WHERE parent_id IS NULL AND is_trashed = 0 ORDER BY position",
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function listChildrenImpl(driver: SqlDriver, parentId: string): Promise<Page[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM pages WHERE parent_id = ? AND is_trashed = 0 ORDER BY position",
    [parentId],
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function renamePageImpl(driver: SqlDriver, input: RenamePageInput): Promise<Page> {
  const title = validateTitle(input.title);
  return withTransaction(driver, async () => {
    const existing = await requirePageRow(driver, input.pageId);
    if (existing.is_trashed === 1) {
      throw new PageTrashedError(input.pageId, "cannot rename a trashed page; restore it first");
    }
    const now = nowIso();
    await driver.execute("UPDATE pages SET title = ?, updated_at = ? WHERE id = ?", [
      title,
      now,
      input.pageId,
    ]);
    return requirePage(driver, input.pageId);
  });
}

/**
 * Walks the ancestor chain starting at `startParentId`, throwing
 * {@link CycleDetectedError} if `pageId` appears anywhere in it (which would
 * mean `startParentId` is a descendant of `pageId`, i.e. the move would
 * nest a page under itself).
 */
async function assertNoCycle(
  driver: SqlDriver,
  pageId: string,
  startParentId: string | null,
): Promise<void> {
  const visited = new Set<string>();
  let cursor = startParentId;
  while (cursor !== null) {
    if (cursor === pageId) {
      throw new CycleDetectedError(pageId, startParentId ?? "root");
    }
    if (visited.has(cursor)) break; // defensive: pre-existing cycle, stop instead of looping forever
    visited.add(cursor);
    const rows = await driver.select<{ parent_id: string | null }>(
      "SELECT parent_id FROM pages WHERE id = ?",
      [cursor],
    );
    cursor = rows[0]?.parent_id ?? null;
  }
}

async function movePageImpl(driver: SqlDriver, input: MovePageInput): Promise<Page> {
  const { pageId, newParentId } = input;
  return withTransaction(driver, async () => {
    const page = await requirePageRow(driver, pageId);
    if (page.is_trashed === 1) {
      throw new PageTrashedError(pageId, "cannot move a trashed page; restore it first");
    }

    if (newParentId !== null) {
      if (newParentId === pageId) {
        throw new CycleDetectedError(pageId, newParentId);
      }
      const parentRow = await fetchPageRow(driver, newParentId);
      if (!parentRow) throw new ParentNotFoundError(newParentId);
      if (parentRow.is_trashed === 1) {
        throw new InvalidParentError(newParentId, "cannot move a page under a trashed parent");
      }
      await assertNoCycle(driver, pageId, parentRow.parent_id);
    }

    const now = nowIso();
    const position = await nextSiblingPosition(driver, newParentId);
    await driver.execute(
      "UPDATE pages SET parent_id = ?, position = ?, updated_at = ? WHERE id = ?",
      [newParentId, position, now, pageId],
    );
    return requirePage(driver, pageId);
  });
}

async function movePageToTrashImpl(driver: SqlDriver, id: string): Promise<Page> {
  return withTransaction(driver, async () => {
    const page = await requirePageRow(driver, id);
    if (page.is_trashed === 1) {
      return rowToPage(page); // already trashed: idempotent no-op
    }
    const now = nowIso();
    await driver.execute(
      `${DESCENDANTS_CTE} UPDATE pages SET is_trashed = 1, trashed_at = ?, updated_at = ?
       WHERE id IN (SELECT id FROM descendants)`,
      [id, now, now],
    );
    return requirePage(driver, id);
  });
}

async function restorePageImpl(driver: SqlDriver, id: string): Promise<Page> {
  return withTransaction(driver, async () => {
    const page = await requirePageRow(driver, id);
    if (page.is_trashed === 0) {
      return rowToPage(page); // already active: idempotent no-op
    }

    // Fall back to root if the original parent no longer exists or is
    // itself still trashed (e.g. it belongs to a different, still-trashed
    // subtree) — see docs/PHASE_1_PLAN.md restore fallback rule.
    let targetParentId = page.parent_id;
    if (targetParentId !== null) {
      const parentRow = await fetchPageRow(driver, targetParentId);
      if (!parentRow || parentRow.is_trashed === 1) {
        targetParentId = null;
      }
    }

    const now = nowIso();
    if (targetParentId !== page.parent_id) {
      await driver.execute("UPDATE pages SET parent_id = ? WHERE id = ?", [targetParentId, id]);
    }

    // The whole subtree was cascade-trashed together, so it is
    // cascade-restored together too.
    await driver.execute(
      `${DESCENDANTS_CTE} UPDATE pages SET is_trashed = 0, trashed_at = NULL, updated_at = ?
       WHERE id IN (SELECT id FROM descendants)`,
      [id, now],
    );
    return requirePage(driver, id);
  });
}

async function nextFavoritePosition(driver: SqlDriver): Promise<number> {
  const rows = await driver.select<{ next_position: number }>(
    "SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM favorites",
  );
  return rows[0]?.next_position ?? 0;
}

async function addFavoriteImpl(driver: SqlDriver, pageId: string): Promise<Favorite> {
  return withTransaction(driver, async () => {
    await requirePageRow(driver, pageId); // rejects nonexistent pages

    const existingRows = await driver.select<unknown>(
      "SELECT * FROM favorites WHERE page_id = ?",
      [pageId],
    );
    if (existingRows[0]) {
      // Already favorited: idempotent, return the existing record rather
      // than inserting a duplicate.
      return rowToFavorite(favoriteRowSchema.parse(existingRows[0]));
    }

    const now = nowIso();
    const position = await nextFavoritePosition(driver);
    await driver.execute(
      "INSERT INTO favorites (page_id, position, created_at) VALUES (?, ?, ?)",
      [pageId, position, now],
    );
    return { pageId, position, createdAt: now };
  });
}

async function removeFavoriteImpl(driver: SqlDriver, pageId: string): Promise<void> {
  await driver.execute("DELETE FROM favorites WHERE page_id = ?", [pageId]);
}

async function listFavoritesImpl(driver: SqlDriver): Promise<Page[]> {
  const rows = await driver.select<unknown>(
    `SELECT pages.* FROM favorites
     JOIN pages ON pages.id = favorites.page_id
     WHERE pages.is_trashed = 0
     ORDER BY favorites.position ASC, favorites.created_at ASC`,
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function isFavoriteImpl(driver: SqlDriver, pageId: string): Promise<boolean> {
  const rows = await driver.select<{ page_id: string }>(
    "SELECT page_id FROM favorites WHERE page_id = ? LIMIT 1",
    [pageId],
  );
  return rows.length > 0;
}

async function listTrashedPagesImpl(driver: SqlDriver): Promise<Page[]> {
  const rows = await driver.select<unknown>(
    "SELECT * FROM pages WHERE is_trashed = 1 ORDER BY trashed_at DESC, position ASC",
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function recordRecentPageImpl(driver: SqlDriver, pageId: string): Promise<RecentPage> {
  return withTransaction(driver, async () => {
    await requirePageRow(driver, pageId); // rejects nonexistent pages
    const now = nowIso();
    await driver.execute(
      `INSERT INTO recent_pages (page_id, visited_at) VALUES (?, ?)
       ON CONFLICT(page_id) DO UPDATE SET visited_at = excluded.visited_at`,
      [pageId, now],
    );
    return { pageId, visitedAt: now };
  });
}

async function listRecentPagesImpl(
  driver: SqlDriver,
  limit: number = DEFAULT_RECENT_PAGES_LIMIT,
): Promise<Page[]> {
  const limitResult = recentPagesLimitSchema.safeParse(limit);
  if (!limitResult.success) {
    throw new ValidationError(limitResult.error.issues[0]?.message ?? "Invalid limit");
  }
  const rows = await driver.select<unknown>(
    `SELECT pages.* FROM recent_pages
     JOIN pages ON pages.id = recent_pages.page_id
     WHERE pages.is_trashed = 0
     ORDER BY recent_pages.visited_at DESC
     LIMIT ?`,
    [limitResult.data],
  );
  return rows.map((row) => rowToPage(parsePageRow(row)));
}

async function getPageTreeImpl(driver: SqlDriver): Promise<PageTreeNode[]> {
  const pages = await listPagesImpl(driver);
  const byParent = new Map<string | null, Page[]>();
  for (const page of pages) {
    const siblings = byParent.get(page.parentId) ?? [];
    siblings.push(page);
    byParent.set(page.parentId, siblings);
  }

  function build(parentId: string | null): PageTreeNode[] {
    const children = byParent.get(parentId) ?? [];
    return children.map((child) => ({
      id: child.id,
      parentId: child.parentId,
      title: child.title,
      icon: child.icon,
      isTrashed: child.isTrashed,
      children: build(child.id),
    }));
  }

  return build(null);
}

function parsePageContentRow(row: unknown): PageContentRow {
  const result = pageContentRowSchema.safeParse(row);
  if (!result.success) {
    throw new DatabaseError("Malformed page_contents row returned by the database", {
      cause: result.error,
    });
  }
  return result.data;
}

async function fetchPageContentRow(
  driver: SqlDriver,
  pageId: string,
): Promise<PageContentRow | undefined> {
  const rows = await driver.select<unknown>("SELECT * FROM page_contents WHERE page_id = ?", [
    pageId,
  ]);
  const row = rows[0];
  return row === undefined ? undefined : parsePageContentRow(row);
}

async function getPageContentImpl(driver: SqlDriver, pageId: string): Promise<PageContent> {
  await requirePageRow(driver, pageId); // rejects unknown/invalid page ids

  const row = await fetchPageContentRow(driver, pageId);
  if (!row) throw new ContentNotFoundError(pageId); // defensive: createPage always writes one

  const blocks = parseStoredContent(pageId, row.content_json, row.schema_version);
  return {
    pageId,
    schemaVersion: row.schema_version,
    blocks,
    plainText: row.plain_text,
    updatedAt: row.updated_at,
  };
}

async function savePageContentImpl(
  driver: SqlDriver,
  input: SavePageContentInput,
): Promise<SavePageContentResult> {
  const pageIdResult = uuidSchema.safeParse(input.pageId);
  if (!pageIdResult.success) {
    throw new ValidationError("Invalid page id");
  }

  return withTransaction(driver, async () => {
    const page = await requirePageRow(driver, input.pageId);
    if (page.is_trashed === 1) {
      throw new PageTrashedError(input.pageId, "cannot edit content of a trashed page");
    }

    const contentJson = serializeBlocks(input.blocks);
    const plainText = extractPlainText(input.blocks);
    const now = nowIso();

    // Single UPDATE: migration 0002's trigger cascades pages.updated_at,
    // so this never needs a second app-level statement (see that
    // migration's doc comment for why that matters here specifically).
    const result = await driver.execute(
      `UPDATE page_contents SET schema_version = ?, content_json = ?, plain_text = ?, updated_at = ?
       WHERE page_id = ?`,
      [PAGE_CONTENT_SCHEMA_VERSION, contentJson, plainText, now, input.pageId],
    );
    if (result.rowsAffected === 0) throw new ContentNotFoundError(input.pageId); // defensive

    return { pageId: input.pageId, updatedAt: now };
  });
}

async function withErrorWrapping<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new DatabaseError("Unexpected database error", { cause: error });
  }
}

/** Never call SQL from React components — this factory + the returned
 * repository object are the only place page-related SQL is allowed to
 * live, per docs/ARCHITECTURE.md.
 */
export function createPageRepository(driver: SqlDriver): PageRepository {
  return {
    createPage: (input) => withErrorWrapping(() => createPageImpl(driver, input)),
    getPageById: (id) => withErrorWrapping(() => getPageByIdImpl(driver, id)),
    listPages: () => withErrorWrapping(() => listPagesImpl(driver)),
    listRootPages: () => withErrorWrapping(() => listRootPagesImpl(driver)),
    listChildren: (parentId) => withErrorWrapping(() => listChildrenImpl(driver, parentId)),
    renamePage: (input) => withErrorWrapping(() => renamePageImpl(driver, input)),
    movePage: (input) => withErrorWrapping(() => movePageImpl(driver, input)),
    movePageToTrash: (id) => withErrorWrapping(() => movePageToTrashImpl(driver, id)),
    restorePage: (id) => withErrorWrapping(() => restorePageImpl(driver, id)),
    addFavorite: (pageId) => withErrorWrapping(() => addFavoriteImpl(driver, pageId)),
    removeFavorite: (pageId) => withErrorWrapping(() => removeFavoriteImpl(driver, pageId)),
    listFavorites: () => withErrorWrapping(() => listFavoritesImpl(driver)),
    isFavorite: (pageId) => withErrorWrapping(() => isFavoriteImpl(driver, pageId)),
    recordRecentPage: (pageId) => withErrorWrapping(() => recordRecentPageImpl(driver, pageId)),
    listRecentPages: (limit) => withErrorWrapping(() => listRecentPagesImpl(driver, limit)),
    getPageTree: () => withErrorWrapping(() => getPageTreeImpl(driver)),
    listTrashedPages: () => withErrorWrapping(() => listTrashedPagesImpl(driver)),
    getPageContent: (pageId) => withErrorWrapping(() => getPageContentImpl(driver, pageId)),
    savePageContent: (input) => withErrorWrapping(() => savePageContentImpl(driver, input)),
  };
}
