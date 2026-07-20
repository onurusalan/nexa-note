/**
 * Plain constants shared by thumbnail rendering (`sceneThumbnail.ts`)
 * and its callers. Deliberately kept in a separate, Excalidraw-free
 * module: `sceneThumbnail.ts` imports Excalidraw at module scope
 * (see its own doc comment), so anything an *eagerly-loaded* file
 * needs from it (like `WhiteboardsHomeView.tsx`, which only wants
 * these two numbers, not the renderer itself) must not import that
 * module statically — doing so would pull all of Excalidraw into the
 * eager bundle regardless of which named export is actually used.
 */
export const GALLERY_THUMBNAIL_MAX_DIMENSION = 320;
export const PREVIEW_THUMBNAIL_MAX_DIMENSION = 960;
