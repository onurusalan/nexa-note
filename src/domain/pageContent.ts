import { z } from "zod";
import type { NexaNoteBlock } from "../lib/blockNoteSchema";
import { isoTimestampSchema, uuidSchema } from "./common";
import { EMPTY_PAGE_CONTENT_JSON, PAGE_CONTENT_SCHEMA_VERSION } from "./page";

/**
 * **Editor document schema version** — versions the *shape of
 * `page_contents.content_json`* (currently: "a JSON array of BlockNote
 * `Block` objects"). This is a completely different number from the
 * **database migration version** tracked in `schema_migrations`
 * (`src/db/migrationRunner.ts`), which versions the SQL table/column/
 * trigger structure itself. A future change to BlockNote's document shape
 * (e.g. adopting a new BlockNote major version with an incompatible block
 * format) would bump `PAGE_CONTENT_SCHEMA_VERSION` and require an
 * application-layer content converter — it would NOT necessarily need a
 * new database migration, since `content_json` is just a TEXT column
 * either way. Conversely, adding a new *table* or *column* bumps the
 * migration version and does not, by itself, change this constant.
 *
 * Phase 1A's placeholder content (`EMPTY_PAGE_CONTENT_JSON = "[]"`,
 * written by `createPage`) already used `schema_version = 1` and an empty
 * JSON array — which is *exactly* the "no content yet" representation
 * this phase treats an empty block array as (see
 * `isEmptyStoredDocument`/`toInitialBlocks` below). No conversion or
 * migration was needed for existing Phase 1 pages to become
 * BlockNote-ready.
 *
 * Re-exported here (defined in `./page` since `createPage` needs it) so
 * editor-content code can depend on one module for the whole content model.
 */
export { PAGE_CONTENT_SCHEMA_VERSION, EMPTY_PAGE_CONTENT_JSON };

/**
 * Re-exports the app's own schema-derived Block union
 * (`src/lib/blockNoteSchema.ts`'s `NexaNoteBlock`, which includes
 * `callout`/`toggleListItem` alongside BlockNote's built-ins) under a
 * project-local name, so the rest of the app depends on one alias rather
 * than importing BlockNote types directly. This is a type-only dependency
 * (erased at compile time) — the *module* it comes from also contains
 * React/BlockNote runtime code (custom block components), but `import
 * type` erases that entirely, so `src/domain/**` — otherwise free of
 * React/Tauri runtime dependencies per docs/ARCHITECTURE.md — can
 * reference it without violating that layering rule.
 */
export type EditorBlock = NexaNoteBlock;

export interface PageContent {
  pageId: string;
  schemaVersion: number;
  blocks: EditorBlock[];
  plainText: string;
  updatedAt: string;
}

/**
 * `plainText` is deliberately not part of this input: the repository
 * derives it from `blocks` itself (via `extractPlainText`) so there is one
 * place that can ever produce it, and a caller can never pass a `plainText`
 * that has drifted from the `blocks` actually being saved.
 */
export interface SavePageContentInput {
  pageId: string;
  blocks: EditorBlock[];
}

export interface SavePageContentResult {
  pageId: string;
  updatedAt: string;
}

/**
 * A *structural* sanity check for stored `content_json` — "does this look
 * like a plausible array of BlockNote blocks" (each element has an `id`,
 * `type`, `props` object, and `children` array). It deliberately does
 * **not** attempt to validate every block type's specific `props`/
 * `content` shape (headings' `level`, checklist's `checked`, etc.):
 * BlockNote ships many block types with block-specific prop shapes that
 * evolve across versions, and duplicating that validation here would be
 * both a maintenance burden and a source of false rejections for
 * otherwise-valid content. BlockNote's own editor construction is the
 * final authority on true structural validity — see
 * `src/lib/pageContentCodec.ts`, which wraps editor creation in a
 * try/catch and treats a construction failure as `InvalidContentError`
 * too.
 */
const rawBlockSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    props: z.record(z.string(), z.unknown()).default({}),
    content: z.unknown().optional(),
    children: z.array(z.unknown()).default([]),
  })
  .loose();

export const storedBlocksSchema = z.array(rawBlockSchema);

/** Raw `page_contents` row shape as returned by the SQL driver. */
export const pageContentRowSchema = z.object({
  page_id: uuidSchema,
  schema_version: z.number().int(),
  content_json: z.string(),
  plain_text: z.string(),
  updated_at: isoTimestampSchema,
});
export type PageContentRow = z.infer<typeof pageContentRowSchema>;
