import { z } from "zod";
import { isoTimestampSchema, uuidSchema } from "./common";

export interface Whiteboard {
  id: string;
  title: string;
  sceneJson: string;
  sceneHash: string;
  isFavorite: boolean;
  isTemplate: boolean;
  templateCategory: string | null;
  /** User-facing description shown in the template picker/manager — see migration 0010. Always `null` for a non-template whiteboard. */
  templateDescription: string | null;
  /** A small, locally-rendered PNG data URL derived from `sceneJson` — see migration 0009 and docs/WHITEBOARD_ARCHITECTURE.md "Thumbnails". `null` until the whiteboard is closed at least once with something drawn on it. */
  thumbnailDataUrl: string | null;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
}

export const whiteboardRowSchema = z.object({
  id: uuidSchema,
  title: z.string(),
  scene_json: z.string(),
  scene_hash: z.string(),
  is_favorite: z.union([z.literal(0), z.literal(1)]),
  is_template: z.union([z.literal(0), z.literal(1)]),
  template_category: z.string().nullable(),
  template_description: z.string().nullable(),
  thumbnail_data_url: z.string().nullable(),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
  trashed_at: isoTimestampSchema.nullable(),
});
export type WhiteboardRow = z.infer<typeof whiteboardRowSchema>;

export function rowToWhiteboard(row: WhiteboardRow): Whiteboard {
  return {
    id: row.id,
    title: row.title,
    sceneJson: row.scene_json,
    sceneHash: row.scene_hash,
    isFavorite: row.is_favorite === 1,
    isTemplate: row.is_template === 1,
    templateCategory: row.template_category,
    templateDescription: row.template_description,
    thumbnailDataUrl: row.thumbnail_data_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at,
  };
}

export const WHITEBOARD_REVISION_SOURCES = ["automatic", "manual", "before_restore"] as const;
export type WhiteboardRevisionSource = (typeof WHITEBOARD_REVISION_SOURCES)[number];

export interface WhiteboardRevision {
  id: string;
  whiteboardId: string;
  sceneJson: string;
  sceneHash: string;
  source: WhiteboardRevisionSource;
  label: string | null;
  createdAt: string;
}

export const whiteboardRevisionRowSchema = z.object({
  id: uuidSchema,
  whiteboard_id: uuidSchema,
  scene_json: z.string(),
  scene_hash: z.string(),
  source: z.enum(WHITEBOARD_REVISION_SOURCES),
  label: z.string().nullable(),
  created_at: isoTimestampSchema,
});
export type WhiteboardRevisionRow = z.infer<typeof whiteboardRevisionRowSchema>;

export function rowToWhiteboardRevision(row: WhiteboardRevisionRow): WhiteboardRevision {
  return {
    id: row.id,
    whiteboardId: row.whiteboard_id,
    sceneJson: row.scene_json,
    sceneHash: row.scene_hash,
    source: row.source,
    label: row.label,
    createdAt: row.created_at,
  };
}

/** A brand-new, empty Excalidraw scene — deliberately minimal rather than importing Excalidraw's own types into the domain layer (which has no React/UI dependency anywhere else). */
export const EMPTY_SCENE_JSON = JSON.stringify({
  type: "excalidraw",
  version: 2,
  elements: [],
  appState: {},
  files: {},
});

export const DEFAULT_WHITEBOARD_TITLE = "Untitled Whiteboard";

/**
 * A local image pasted/dropped into a whiteboard, stored via the same
 * Rust `import_attachment_from_bytes` command (hash-derived path,
 * content-sniffed validation, dedup) every other attachment uses — see
 * docs/WHITEBOARD_ARCHITECTURE.md "Local Images". `fileId` is
 * Excalidraw's own file identifier (the key in its `BinaryFiles` map);
 * this row is the only place that maps it back to a `relative_path` on
 * disk, since Excalidraw's own persisted scene JSON never embeds file
 * bytes for whiteboards (`serializeAsJSON(..., "database")` strips
 * `files` entirely by design).
 */
export interface WhiteboardFile {
  whiteboardId: string;
  fileId: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number;
  height: number;
  createdAt: string;
}

export const whiteboardFileRowSchema = z.object({
  whiteboard_id: uuidSchema,
  file_id: z.string().min(1),
  relative_path: z.string(),
  mime_type: z.string(),
  size_bytes: z.number().int().positive(),
  sha256: z.string().length(64),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  created_at: isoTimestampSchema,
});
export type WhiteboardFileRow = z.infer<typeof whiteboardFileRowSchema>;

export function rowToWhiteboardFile(row: WhiteboardFileRow): WhiteboardFile {
  return {
    whiteboardId: row.whiteboard_id,
    fileId: row.file_id,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
  };
}
