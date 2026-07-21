/**
 * Phase 12 — session-lived thumbnail cache for presentation slides,
 * the same shape as `thumbnailCache.ts` (Phase 9): dedupes concurrent
 * requests for the same key into one shared in-flight `Promise`,
 * caches a real `null` for a genuinely empty slide, and lets a caller
 * invalidate in-flight results via a generation counter so a slow
 * render can never overwrite what's now on screen (setup panel closed
 * and reopened on a different whiteboard, a slide reordered mid-render,
 * etc.).
 *
 * Statically imports `presentationThumbnail.ts`, which itself imports
 * Excalidraw transitively — so, exactly like `thumbnailCache.ts`, this
 * module must only ever be reached via a dynamic `await import(...)`,
 * never a static top-level import, from any eagerly-loaded file.
 *
 * Session-only, in-memory — not persisted to disk or the database.
 * Built-in/user scene content only changes via real edits, which
 * happen in the same session that would need a fresh thumbnail
 * anyway, so nothing here needs cross-restart persistence (unlike
 * `whiteboards.thumbnail_data_url`, a real, separate DB column for the
 * *home-screen* whiteboard thumbnail — never conflated with this one).
 */

import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { computeVersionHash } from "../versionHash";
import { renderPresentationSlideThumbnail } from "./presentationThumbnail";
import type { PresentationSlide } from "./presentationPlan";

export const PRESENTATION_THUMBNAIL_RENDERER_VERSION = 1;

const cache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
let generation = 0;

// Bounded concurrency: a setup panel or navigator can request many
// slide thumbnails at once (every visible row mounts together) — this
// caps how many actually render in parallel rather than firing every
// `exportToBlob` call simultaneously, without adding a queueing
// library dependency for what's a small, fixed limit.
const MAX_CONCURRENT_RENDERS = 3;
let activeRenders = 0;
const waitQueue: (() => void)[] = [];

async function acquireRenderSlot(): Promise<void> {
  if (activeRenders < MAX_CONCURRENT_RENDERS) {
    activeRenders += 1;
    return;
  }
  await new Promise<void>((resolve) => waitQueue.push(resolve));
  activeRenders += 1;
}

function releaseRenderSlot(): void {
  activeRenders -= 1;
  const next = waitQueue.shift();
  if (next) next();
}

/** A cheap per-element fingerprint (id + version, not full geometry) — good enough to detect "did the scene change since this thumbnail was cached" without paying for a full JSON serialization on every cache lookup. */
function fingerprintElements(elements: readonly NonDeletedExcalidrawElement[]): string {
  return elements
    .map((el) => `${el.id}:${el.versionNonce}`)
    .sort()
    .join("|");
}

async function computeSlideThumbnailCacheKey(
  whiteboardId: string,
  elements: readonly NonDeletedExcalidrawElement[],
  slide: Pick<PresentationSlide, "key">,
  backgroundMode: string,
): Promise<string> {
  const fingerprint = fingerprintElements(elements);
  const hash = await computeVersionHash(whiteboardId, fingerprint, PRESENTATION_THUMBNAIL_RENDERER_VERSION);
  return `${hash}:${slide.key}:${backgroundMode}`;
}

/** Invalidate any in-flight render — call when the setup panel/navigator closes or the underlying whiteboard changes, so a slow render that resolves after the user has moved on never writes a stale result over a different, later render's correct one. */
export function bumpPresentationThumbnailGeneration(): void {
  generation += 1;
}

export async function getCachedPresentationSlideThumbnail(
  whiteboardId: string,
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  slide: Pick<PresentationSlide, "key" | "source" | "frameId">,
): Promise<string | null> {
  const startedAtGeneration = generation;
  const backgroundMode = appState.viewBackgroundColor ?? "";
  const key = await computeSlideThumbnailCacheKey(whiteboardId, elements, slide, backgroundMode);
  if (cache.has(key)) return cache.get(key) ?? null;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = acquireRenderSlot()
    .then(() => renderPresentationSlideThumbnail(elements, appState, files, slide))
    .then((result) => {
      if (startedAtGeneration === generation) cache.set(key, result);
      return result;
    })
    .finally(() => {
      releaseRenderSlot();
      inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

/** Test-only reset — production code never needs to clear this cache mid-session. */
export function __resetPresentationThumbnailCacheForTests(): void {
  cache.clear();
  inFlight.clear();
  generation = 0;
  activeRenders = 0;
  waitQueue.length = 0;
}
