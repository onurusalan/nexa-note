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
