/**
 * Phase 12 — Excalidraw-independent presentation domain logic: frame
 * eligibility, deterministic default slide ordering, and assembling a
 * `PresentationPlan` from a scene's elements plus a saved custom order.
 * Deliberately has zero dependency on `@excalidraw/excalidraw`, exactly
 * like `whiteboardExportGeometry.ts` — so `PresentationSetupPanel.tsx`
 * (reachable from the eagerly-loaded `WhiteboardEditorView`) can build
 * and render a plan synchronously without breaking the lazy-loading
 * guarantee (see docs/WHITEBOARD_ARCHITECTURE.md "Lazy Loading").
 *
 * A real Excalidraw frame's own declared `x`/`y`/`width`/`height` are
 * already exact, authoritative bounds — unlike export's dimension
 * *estimate* (which has to approximate over arbitrary element sets),
 * nothing here needs a bounding-box engine of its own.
 */

export type PresentationSlideSource = "overview" | "frame" | "fullCanvas";

export interface PresentationSlide {
  /** Stable, unique key — `overview`, `fullCanvas`, or `frame:<frameId>`. Never a raw index (an insertion doesn't renumber existing keys). */
  key: string;
  source: PresentationSlideSource;
  frameId: string | null;
  title: string;
  /** 0-based position in the final presentation sequence. */
  order: number;
}

export interface PresentationPlan {
  slides: PresentationSlide[];
  /** True when the plan fell back to a single full-canvas slide because no eligible frame exists. */
  isFrameless: boolean;
  /** Count of eligible frames found in the scene (0 for a frameless board). */
  frameCount: number;
}

/** Minimal shape presentation logic needs from a scene element — a structural subset of `ExcalidrawElement`, matching the pattern `ExportSelectionElement` already established in `whiteboardExportGeometry.ts`. */
export interface PresentationSceneElement {
  id: string;
  type: string;
  isDeleted?: boolean;
}

/** The subset of a real Excalidraw frame element this module actually reads. */
export interface PresentationFrameLike {
  id: string;
  type: string;
  isDeleted?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string | null;
}

/**
 * A real, presentable frame: `type === "frame"` exactly (NexaNote has
 * no AI "magicframe" feature — `aiEnabled` is never set on the
 * `<Excalidraw>` instance — so magic frames are out of scope, not
 * silently treated as ordinary slides), non-deleted, and with finite,
 * positive bounds. Never classifies by visual appearance (an ordinary
 * rectangle that merely looks like a frame border is never eligible).
 */
export function isEligiblePresentationFrame(
  element: PresentationFrameLike,
): element is PresentationFrameLike {
  if (element.type !== "frame") return false;
  if (element.isDeleted) return false;
  const { x, y, width, height } = element;
  if (![x, y, width, height].every(Number.isFinite)) return false;
  if (width <= 0 || height <= 0) return false;
  return true;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

// Row-grouping tolerance: half the median frame height, clamped to a
// sane range — small enough that two intentionally stacked frames
// never merge into one row, large enough that a few px of manual
// misalignment doesn't split an intended row in two.
const ROW_TOLERANCE_FACTOR = 0.5;
const MIN_ROW_TOLERANCE_PX = 24;
const MAX_ROW_TOLERANCE_PX = 240;

/**
 * Deterministic spatial ordering: group frames into visual rows (top
 * anchor ± tolerance), sort rows top-to-bottom, sort each row
 * left-to-right, and break any remaining tie by stable frame id. Never
 * consults scene array order, creation time, DOM order, or the current
 * viewport — the same input always produces the same output.
 */
export function buildDefaultFrameOrder(frames: readonly PresentationFrameLike[]): string[] {
  if (frames.length === 0) return [];
  const tolerance = clamp(median(frames.map((f) => f.height)) * ROW_TOLERANCE_FACTOR, MIN_ROW_TOLERANCE_PX, MAX_ROW_TOLERANCE_PX);

  const sortedByTop = [...frames].sort((a, b) => a.y - b.y || a.id.localeCompare(b.id));
  const rows: PresentationFrameLike[][] = [];
  for (const frame of sortedByTop) {
    const row = rows.find((candidate) => Math.abs(candidate[0].y - frame.y) <= tolerance);
    if (row) row.push(frame);
    else rows.push([frame]);
  }

  rows.sort((a, b) => a[0].y - b[0].y || a[0].id.localeCompare(b[0].id));

  const orderedIds: string[] = [];
  for (const row of rows) {
    const sortedRow = [...row].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
    orderedIds.push(...sortedRow.map((f) => f.id));
  }
  return orderedIds;
}

/**
 * Reconciles a saved custom order against the current default order:
 * stale ids (deleted/invalid frames no longer in `defaultOrder`) and
 * duplicate ids are dropped, and any frame not mentioned by the saved
 * order (newly added since it was saved) is appended at the end in
 * default-order position — so a custom order is never lost wholesale
 * just because one frame was removed or one was added.
 */
export function resolveFrameOrder(
  defaultOrder: readonly string[],
  customOrder: readonly string[] | null,
): string[] {
  if (!customOrder || customOrder.length === 0) return [...defaultOrder];
  const defaultSet = new Set(defaultOrder);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of customOrder) {
    if (defaultSet.has(id) && !seen.has(id)) {
      result.push(id);
      seen.add(id);
    }
  }
  for (const id of defaultOrder) {
    if (!seen.has(id)) result.push(id);
  }
  return result;
}

/** `Slide 1`, `Slide 2`, … when a frame has no name — never exposes the frame's element id or a UUID. */
export function resolveFrameTitle(frame: PresentationFrameLike, indexInFrameOrder: number): string {
  const name = frame.name?.trim();
  return name && name.length > 0 ? name : `Slide ${indexInFrameOrder + 1}`;
}

export const OVERVIEW_SLIDE_TITLE = "Board overview";
export const FULL_CANVAS_SLIDE_TITLE = "Full whiteboard";

/** Two or more frame slides recommend the overview on by default; a single frame doesn't need one. */
export function recommendedIncludeOverview(frameCount: number): boolean {
  return frameCount >= 2;
}

export interface BuildPresentationPlanInput {
  /** Every scene element (frames and non-frames) — used only to detect "does the board have any content at all". */
  allElements: readonly PresentationSceneElement[];
  /** Just the frame-shaped elements from the same scene. */
  frames: readonly PresentationFrameLike[];
  includeOverview: boolean;
  /** A previously saved order (may reference stale/missing frame ids) or `null` to use the deterministic default. */
  customFrameOrder: readonly string[] | null;
}

/**
 * Assembles the full, orderable slide list for a scene:
 * - No content at all → empty plan (presentation stays disabled).
 * - Content but zero eligible frames → one `fullCanvas` slide.
 * - One or more eligible frames → frame slides in resolved order, with
 *   an optional `overview` slide always first.
 */
export function buildPresentationPlan(input: BuildPresentationPlanInput): PresentationPlan {
  const hasContent = input.allElements.some((el) => !el.isDeleted);
  if (!hasContent) return { slides: [], isFrameless: false, frameCount: 0 };

  const frames = input.frames.filter(isEligiblePresentationFrame);
  if (frames.length === 0) {
    return {
      slides: [{ key: "fullCanvas", source: "fullCanvas", frameId: null, title: FULL_CANVAS_SLIDE_TITLE, order: 0 }],
      isFrameless: true,
      frameCount: 0,
    };
  }

  const defaultOrder = buildDefaultFrameOrder(frames);
  const finalOrder = resolveFrameOrder(defaultOrder, input.customFrameOrder);
  const frameById = new Map(frames.map((f) => [f.id, f]));
  const overviewOffset = input.includeOverview ? 1 : 0;

  const frameSlides: PresentationSlide[] = finalOrder.map((id, index) => ({
    key: `frame:${id}`,
    source: "frame",
    frameId: id,
    title: resolveFrameTitle(frameById.get(id)!, index),
    order: index + overviewOffset,
  }));

  const slides: PresentationSlide[] = input.includeOverview
    ? [{ key: "overview", source: "overview", frameId: null, title: OVERVIEW_SLIDE_TITLE, order: 0 }, ...frameSlides]
    : frameSlides;

  return { slides, isFrameless: false, frameCount: frames.length };
}

/** The slide key matching `preferredFrameId` if it's actually part of the plan, otherwise the plan's first slide (or `null` for an empty plan). */
export function resolveStartSlideKey(plan: PresentationPlan, preferredFrameId: string | null): string | null {
  if (preferredFrameId) {
    const match = plan.slides.find((slide) => slide.frameId === preferredFrameId);
    if (match) return match.key;
  }
  return plan.slides[0]?.key ?? null;
}
