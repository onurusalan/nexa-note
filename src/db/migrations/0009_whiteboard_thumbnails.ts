import type { Migration } from "./types";

/**
 * A small, locally-rendered PNG preview of a whiteboard's current scene,
 * shown on the Whiteboards home screen and the embedded page block
 * instead of a fixed icon. Stored as a data URL directly on the
 * `whiteboards` row (nullable `ADD COLUMN`, no table rebuild needed —
 * unlike migration 0004/0008, nothing here narrows an existing
 * constraint) rather than as a physical file through the attachment
 * pipeline: a thumbnail is a small, fully-derived cache artifact (always
 * regenerable from `scene_json`), not a user-provided asset, so it does
 * not need hash-based dedup, a `relative_path`, or its own lifecycle —
 * it is simply overwritten whenever the scene it was derived from is
 * saved. See docs/WHITEBOARD_ARCHITECTURE.md "Thumbnails".
 */
export const migration0009WhiteboardThumbnails: Migration = {
  version: 9,
  name: "whiteboard_thumbnails",
  up: [`ALTER TABLE whiteboards ADD COLUMN thumbnail_data_url TEXT NULL`],
};
