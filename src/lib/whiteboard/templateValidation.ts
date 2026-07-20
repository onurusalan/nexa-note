/**
 * Structural validation for scenes built with `templateComponents.ts`
 * — real checks a hand-authored template can actually fail (a typo'd
 * id, a dangling binding, an empty required label, a shape placed
 * miles off-canvas), run as part of this session's template test
 * suite rather than trusted by inspection. See
 * docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md "Validation".
 */

import type { TemplateElementInput } from "./templateComponents";

const SHAPE_TYPES = new Set(["rectangle", "ellipse", "diamond"]);

export interface SceneBoundsLimit {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const DEFAULT_SCENE_BOUNDS: SceneBoundsLimit = {
  minX: -200,
  minY: -200,
  maxX: 4000,
  maxY: 4000,
};

/** Every element id must be unique within the scene. */
export function findDuplicateIds(elements: TemplateElementInput[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const el of elements) {
    if (seen.has(el.id)) duplicates.add(el.id);
    seen.add(el.id);
  }
  return Array.from(duplicates);
}

/** Every `containerId`/`startBinding`/`endBinding`/`boundElements[].id` reference must point at a real element in the same scene. */
export function findInvalidBindings(elements: TemplateElementInput[]): string[] {
  const ids = new Set(elements.map((e) => e.id));
  const problems: string[] = [];
  for (const el of elements) {
    if (el.containerId && !ids.has(el.containerId)) {
      problems.push(`${el.id}: containerId "${el.containerId}" does not exist`);
    }
    if (el.startBinding && !ids.has(el.startBinding.elementId)) {
      problems.push(`${el.id}: startBinding "${el.startBinding.elementId}" does not exist`);
    }
    if (el.endBinding && !ids.has(el.endBinding.elementId)) {
      problems.push(`${el.id}: endBinding "${el.endBinding.elementId}" does not exist`);
    }
    for (const bound of el.boundElements ?? []) {
      if (!ids.has(bound.id)) {
        problems.push(`${el.id}: boundElements references "${bound.id}" which does not exist`);
      }
    }
  }
  return problems;
}

/** An arrow with a `startBinding`/`endBinding` is "orphaned" if the shape it claims to bind to doesn't list it back in its own `boundElements` — the relationship must be reciprocal for Excalidraw to treat the connection as live. */
export function findOrphanConnectors(elements: TemplateElementInput[]): string[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const problems: string[] = [];
  for (const el of elements) {
    if (el.type !== "arrow") continue;
    for (const binding of [el.startBinding, el.endBinding]) {
      if (!binding) continue;
      const target = byId.get(binding.elementId);
      const backReference = target?.boundElements?.some((b) => b.id === el.id && b.type === "arrow");
      if (!backReference) {
        problems.push(`${el.id}: bound to "${binding.elementId}" but that element doesn't list it back in boundElements`);
      }
    }
  }
  return problems;
}

/** A connector must never bind its start and end to the same element — a real authoring bug, not a valid (zero-length) relationship. */
export function findSelfBoundConnectors(elements: TemplateElementInput[]): string[] {
  return elements
    .filter((el) => el.type === "arrow" && el.startBinding && el.endBinding && el.startBinding.elementId === el.endBinding.elementId)
    .map((el) => el.id);
}

/** A shape's `boundElements` must list a given connector id at most once — Excalidraw itself only ever writes one reciprocal record per real binding, so a duplicate is always an authoring bug (e.g. `bindConnector` called twice for the same arrow/shape pair). */
export function findDuplicateBoundElementReferences(elements: TemplateElementInput[]): string[] {
  const problems: string[] = [];
  for (const el of elements) {
    const seen = new Map<string, number>();
    for (const bound of el.boundElements ?? []) {
      seen.set(bound.id, (seen.get(bound.id) ?? 0) + 1);
    }
    for (const [id, count] of seen) {
      if (count > 1) problems.push(`${el.id}: boundElements lists "${id}" ${count} times`);
    }
  }
  return problems;
}

/** Any text element (free or bound) must carry non-empty text — a silently-empty label is a real authoring bug, not valid content. */
export function findEmptyTextLabels(elements: TemplateElementInput[]): string[] {
  return elements.filter((el) => el.type === "text" && (!el.text || el.text.trim().length === 0)).map((el) => el.id);
}

/** Every shape/frame must have positive width and height — a zero/negative-sized element renders invisibly and is always an authoring mistake here. */
export function findInvalidDimensions(elements: TemplateElementInput[]): string[] {
  return elements
    .filter((el) => el.type !== "text" && el.type !== "arrow")
    .filter((el) => !(typeof el.width === "number" && el.width > 0 && typeof el.height === "number" && el.height > 0))
    .map((el) => el.id);
}

/** Every element must stay within a generous but real bounding box — catches an off-by-one-zero coordinate typo that would otherwise place a shape miles off any reasonable canvas viewport. */
export function findOutOfBoundsElements(
  elements: TemplateElementInput[],
  limit: SceneBoundsLimit = DEFAULT_SCENE_BOUNDS,
): string[] {
  return elements
    .filter((el) => {
      const w = el.width ?? 0;
      const h = el.height ?? 0;
      return el.x < limit.minX || el.y < limit.minY || el.x + w > limit.maxX || el.y + h > limit.maxY;
    })
    .map((el) => el.id);
}

function boundsOf(el: TemplateElementInput): { x: number; y: number; width: number; height: number } {
  return { x: el.x, y: el.y, width: el.width ?? 0, height: el.height ?? 0 };
}

function overlapArea(a: ReturnType<typeof boundsOf>, b: ReturnType<typeof boundsOf>): number {
  const overlapX = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const overlapY = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return overlapX * overlapY;
}

/**
 * Finds pairs of top-level shapes (rectangle/ellipse/diamond) that
 * are *near-fully* overlapping (>= 90% of the smaller shape's area)
 * **and** comparably sized (the smaller is at least 30% of the
 * larger's area) — a real sign of a duplicate/mis-positioned element,
 * the kind of copy-paste-and-forgot-to-move-it bug a hand-authored
 * template can actually have. The size-ratio condition is what keeps
 * this from flagging legitimate nested composition: a small
 * step-number badge sitting almost entirely inside its much larger
 * parent node, or a section header bar nested inside its much larger
 * column container, are intentional designs (the smaller shape is a
 * tiny fraction of the larger one's area) this check must not flag —
 * only two shapes of *similar* size that overlap almost completely,
 * which is never an intentional design in this template system.
 */
export function findOverlappingPrimaryShapes(elements: TemplateElementInput[]): [string, string][] {
  const shapes = elements.filter((el) => SHAPE_TYPES.has(el.type));
  const pairs: [string, string][] = [];
  for (let i = 0; i < shapes.length; i += 1) {
    for (let j = i + 1; j < shapes.length; j += 1) {
      const a = boundsOf(shapes[i]);
      const b = boundsOf(shapes[j]);
      const areaA = a.width * a.height;
      const areaB = b.width * b.height;
      if (areaA === 0 || areaB === 0) continue;
      const smaller = Math.min(areaA, areaB);
      const larger = Math.max(areaA, areaB);
      if (smaller / larger < 0.3) continue;
      const overlap = overlapArea(a, b);
      if (overlap / smaller >= 0.9) {
        pairs.push([shapes[i].id, shapes[j].id]);
      }
    }
  }
  return pairs;
}

export interface SceneValidationResult {
  valid: boolean;
  duplicateIds: string[];
  invalidBindings: string[];
  orphanConnectors: string[];
  selfBoundConnectors: string[];
  duplicateBoundElementReferences: string[];
  emptyTextLabels: string[];
  invalidDimensions: string[];
  outOfBoundsElements: string[];
  overlappingShapes: [string, string][];
}

/** Runs every structural check and returns one combined result — the single entry point template tests should use. */
export function validateScene(elements: TemplateElementInput[], bounds?: SceneBoundsLimit): SceneValidationResult {
  const duplicateIds = findDuplicateIds(elements);
  const invalidBindings = findInvalidBindings(elements);
  const orphanConnectors = findOrphanConnectors(elements);
  const selfBoundConnectors = findSelfBoundConnectors(elements);
  const duplicateBoundElementReferences = findDuplicateBoundElementReferences(elements);
  const emptyTextLabels = findEmptyTextLabels(elements);
  const invalidDimensions = findInvalidDimensions(elements);
  const outOfBoundsElements = findOutOfBoundsElements(elements, bounds);
  const overlappingShapes = findOverlappingPrimaryShapes(elements);
  return {
    valid:
      duplicateIds.length === 0 &&
      invalidBindings.length === 0 &&
      orphanConnectors.length === 0 &&
      selfBoundConnectors.length === 0 &&
      duplicateBoundElementReferences.length === 0 &&
      emptyTextLabels.length === 0 &&
      invalidDimensions.length === 0 &&
      outOfBoundsElements.length === 0 &&
      overlappingShapes.length === 0,
    duplicateIds,
    invalidBindings,
    orphanConnectors,
    selfBoundConnectors,
    duplicateBoundElementReferences,
    emptyTextLabels,
    invalidDimensions,
    outOfBoundsElements,
    overlappingShapes,
  };
}
