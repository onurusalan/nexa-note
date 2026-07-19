import type { Migration } from "./types";

/**
 * Local image support for whiteboards. Excalidraw's own persisted scene
 * JSON never embeds file bytes for a whiteboard — `serializeAsJSON(...,
 * "database")` strips `files` entirely by design (see
 * `node_modules/@excalidraw/excalidraw`'s `data/json.ts`), so without
 * this table an image pasted/dropped into a whiteboard would disappear
 * on reload. This table maps Excalidraw's own per-scene `fileId` back to
 * a physical file stored via the *same* Rust `import_attachment_from_bytes`
 * command every other attachment already uses — reusing its hashing,
 * content-sniffed validation, size limits, and hash-derived dedup rather
 * than inventing a second storage path.
 *
 * Deliberately its own table rather than widening the existing
 * page-owned `attachments` table (`page_id TEXT NOT NULL REFERENCES
 * pages(id)`): a whiteboard is not a page, and loosening `attachments`'
 * already-shipped, heavily tested `page_id` constraint (nullable +
 * mutually-exclusive-owner CHECK) is a materially larger and riskier
 * migration than this session's scope justifies for what is, at the
 * storage layer, just another `(owner, file) -> relative_path` mapping.
 * The physical files themselves still live in the same on-disk store the
 * Rust command already writes to, so cross-feature dedup (a whiteboard
 * reusing an image byte-for-byte identical to one already attached to a
 * page) still happens automatically via the shared `sha256`-derived path.
 *
 * `file_id` is Excalidraw's own identifier, not a NexaNote-generated one
 * — stable for the lifetime of a scene, but only unique within a single
 * whiteboard's own file map, hence the composite primary key.
 */
export const migration0008WhiteboardFiles: Migration = {
  version: 8,
  name: "whiteboard_files",
  up: [
    `CREATE TABLE whiteboard_files (
      whiteboard_id TEXT NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
      file_id TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
      size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      width INTEGER NOT NULL CHECK (width > 0),
      height INTEGER NOT NULL CHECK (height > 0),
      created_at TEXT NOT NULL,
      PRIMARY KEY (whiteboard_id, file_id)
    )`,
    `CREATE INDEX idx_whiteboard_files_whiteboard_id ON whiteboard_files(whiteboard_id)`,
    `CREATE INDEX idx_whiteboard_files_sha256 ON whiteboard_files(sha256)`,
  ],
};
