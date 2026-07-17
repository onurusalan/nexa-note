import { z } from "zod";
import { isoTimestampSchema, nullableUuidSchema, uuidSchema } from "./common";

export const MAX_TITLE_LENGTH = 200;

/**
 * Page title policy: trim surrounding whitespace, reject empty-after-trim,
 * enforce a maximum length. Callers must not rely on the UI to have already
 * validated this — repository write paths validate independently.
 */
export const pageTitleSchema = z
  .string()
  .trim()
  .min(1, "Title must not be empty")
  .max(MAX_TITLE_LENGTH, `Title must be ${MAX_TITLE_LENGTH} characters or fewer`);

export const DEFAULT_RECENT_PAGES_LIMIT = 50;
export const MAX_RECENT_PAGES_LIMIT = 200;

export const recentPagesLimitSchema = z
  .number()
  .int("Limit must be an integer")
  .positive("Limit must be positive")
  .max(MAX_RECENT_PAGES_LIMIT, `Limit must be ${MAX_RECENT_PAGES_LIMIT} or fewer`);

/** Public domain representation of a page (camelCase, boolean flags). */
export interface Page {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  position: number;
  isTrashed: boolean;
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Lightweight projection of a page, e.g. for tree/list rendering. */
export interface PageSummary {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  isTrashed: boolean;
}

export interface PageTreeNode extends PageSummary {
  children: PageTreeNode[];
}

/**
 * Editor document schema version for `page_contents.content_json`, and the
 * empty-document representation `createPage` writes at page-creation time
 * (an empty JSON array of BlockNote blocks). Defined here, alongside `Page`,
 * because `pageRepository.createPage` needs them for the page-creation
 * INSERT independently of the rest of the editor content domain model.
 * See `src/domain/pageContent.ts` for the full content model (`PageContent`,
 * `EditorBlock`, validation) built on top of this same constant.
 */
export const PAGE_CONTENT_SCHEMA_VERSION = 1;
export const EMPTY_PAGE_CONTENT_JSON = JSON.stringify([]);

export interface Favorite {
  pageId: string;
  position: number;
  createdAt: string;
}

export interface RecentPage {
  pageId: string;
  visitedAt: string;
}

export const createPageInputSchema = z.object({
  title: z.string(),
  parentId: nullableUuidSchema.optional(),
  icon: z.string().nullable().optional(),
});
export type CreatePageInput = z.infer<typeof createPageInputSchema>;

export const renamePageInputSchema = z.object({
  pageId: uuidSchema,
  title: z.string(),
});
export type RenamePageInput = z.infer<typeof renamePageInputSchema>;

export const movePageInputSchema = z.object({
  pageId: uuidSchema,
  newParentId: nullableUuidSchema,
});
export type MovePageInput = z.infer<typeof movePageInputSchema>;

/** Raw `pages` row shape as returned by the SQL driver (snake_case, SQLite integer booleans). */
export const pageRowSchema = z.object({
  id: uuidSchema,
  parent_id: nullableUuidSchema,
  title: z.string(),
  icon: z.string().nullable(),
  position: z.number().int(),
  is_trashed: z.number().int().min(0).max(1),
  trashed_at: isoTimestampSchema.nullable(),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
});
export type PageRow = z.infer<typeof pageRowSchema>;

export function rowToPage(row: PageRow): Page {
  return {
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    icon: row.icon,
    position: row.position,
    isTrashed: row.is_trashed === 1,
    trashedAt: row.trashed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const favoriteRowSchema = z.object({
  page_id: uuidSchema,
  position: z.number().int(),
  created_at: isoTimestampSchema,
});
export type FavoriteRow = z.infer<typeof favoriteRowSchema>;

export function rowToFavorite(row: FavoriteRow): Favorite {
  return { pageId: row.page_id, position: row.position, createdAt: row.created_at };
}

export const recentPageRowSchema = z.object({
  page_id: uuidSchema,
  visited_at: isoTimestampSchema,
});
export type RecentPageRow = z.infer<typeof recentPageRowSchema>;

export function rowToRecentPage(row: RecentPageRow): RecentPage {
  return { pageId: row.page_id, visitedAt: row.visited_at };
}
