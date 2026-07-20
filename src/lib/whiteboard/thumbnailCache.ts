/**
 * Phase 9 — an in-memory, session-lived thumbnail cache for the
 * template gallery. Reuses `computeVersionHash()` (already exported
 * from `versionHash.ts` for page version-history dedup) for the cache
 * key rather than adding a fourth SHA-256 helper to the codebase —
 * `computeVersionHash(templateId, sceneJson, RENDERER_VERSION)`
 * naturally folds id + real scene content + renderer version into one
 * hash, exactly the three inputs a thumbnail cache key needs.
 *
 * **Caching strategy, stated honestly**: this cache lives only for the
 * current app session (a plain in-memory `Map`), not on disk. Built-in
 * templates are static, bundled JS — their content can only change
 * across an app *version* upgrade, at which point a fresh process
 * naturally starts with an empty cache and regenerates once; nothing
 * ever needs invalidating mid-session, since `WHITEBOARD_TEMPLATES`
 * never mutates at runtime. This satisfies "don't regenerate on every
 * gallery open" (the actual, repeated user-facing cost this exists to
 * avoid) without the added complexity of a disk-backed cache for
 * content that's already free to regenerate once per app launch.
 * Persisted, cross-restart caching is exactly what already exists for
 * *user* templates — `whiteboards.thumbnail_data_url` — a real DB
 * column, not reimplemented here.
 *
 * **Bounded concurrency & stale-result protection**: `getCachedThumbnail`
 * deduplicates concurrent requests for the same key into one shared
 * in-flight `Promise` (opening the gallery and immediately typing a
 * search query, for instance, must never trigger the same template's
 * thumbnail rendering twice), and a generation counter (`bumpGeneration`)
 * lets a caller (the gallery closing, or a newer render superseding an
 * older one) invalidate in-flight results so a slow, stale render can
 * never overwrite what's now on screen.
 */

/**
 * Statically imports `sceneThumbnail.ts`, which itself imports
 * Excalidraw at module scope — so, exactly like `sceneThumbnail.ts`
 * and `whiteboardThumbnail.ts`, this module must only ever be reached
 * via a dynamic `await import(...)`, never a static top-level import,
 * from any eagerly-loaded file (`TemplateThumbnail.tsx` does this,
 * since it's rendered from `WhiteboardsHomeView`, which `AppRoutes.tsx`
 * imports eagerly).
 */
import { computeVersionHash } from "../versionHash";
import { renderSceneThumbnailFromJson } from "./sceneThumbnail";

export const THUMBNAIL_RENDERER_VERSION = 1;

const cache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
let generation = 0;

export async function computeThumbnailCacheKey(templateId: string, sceneJson: string): Promise<string> {
  return computeVersionHash(templateId, sceneJson, THUMBNAIL_RENDERER_VERSION);
}

/** Invalidates any in-flight render — call when the gallery closes, so a slow render that resolves after the user has moved on never writes a stale result into the cache a *different* later render already correctly populated. */
export function bumpThumbnailGeneration(): void {
  generation += 1;
}

/**
 * Returns a cached thumbnail immediately if present; otherwise renders
 * it once (deduped across concurrent callers for the same key) and
 * caches the result — including a real `null` for a genuinely empty
 * scene, so an empty template is never re-rendered every time it's
 * requested either.
 */
export async function getCachedThumbnail(
  templateId: string,
  sceneJson: string,
  maxDimension: number,
): Promise<string | null> {
  // Captured synchronously, before any `await` — a generation bump
  // that happens while this call's own cache-key hash is still being
  // computed must still count as "issued before this request started",
  // or a bump racing the very start of a request would never actually
  // invalidate it.
  const startedAtGeneration = generation;
  const key = `${await computeThumbnailCacheKey(templateId, sceneJson)}:${maxDimension}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const promise = renderSceneThumbnailFromJson(sceneJson, maxDimension)
    .then((result) => {
      if (startedAtGeneration === generation) {
        cache.set(key, result);
      }
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return promise;
}

/** Test-only reset — production code never needs to clear this cache mid-session. */
export function __resetThumbnailCacheForTests(): void {
  cache.clear();
  inFlight.clear();
  generation = 0;
}
