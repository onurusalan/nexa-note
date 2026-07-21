/**
 * Structural scene validation — originally built for hand-authored
 * template scenes (`templateComponents.ts`), generalized in Phase 13
 * to a minimal structural interface (`ValidatableElement`) so the same
 * checks also validate *real* canonical Excalidraw scenes (live
 * exports, revision-restored scenes, user-template clones, imported
 * files) without a second, duplicate implementation — see
 * `sceneIntegrity.ts`, which reuses every function here and adds the
 * checks that only make sense against a full canonical element
 * (finite version/versionNonce/angle, frame/group references,
 * page-link/local-image safety). `TemplateElementInput` and a real
 * `ExcalidrawElement` both satisfy `ValidatableElement` structurally,
 * so every existing template-test call site below keeps working
 * unchanged. See docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md "Validation"
 * and docs/WHITEBOARD_RELEASE_READINESS.md "Scene integrity".
 */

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

/** The minimal shape every check below actually reads — deliberately narrower than `TemplateElementInput` (which itself is narrower than a real `ExcalidrawElement`), so both satisfy it structurally with no cast. */
export interface ValidatableElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  containerId?: string;
  boundElements?: readonly { id: string; type: string }[] | null;
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  isDeleted?: boolean;
}

/** Every element id must be unique within the scene. */
export function findDuplicateIds<T extends ValidatableElement>(elements: readonly T[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const el of elements) {
    if (seen.has(el.id)) duplicates.add(el.id);
    seen.add(el.id);
  }
  return Array.from(duplicates);
}

/** Every `containerId`/`startBinding`/`endBinding`/`boundElements[].id` reference must point at a real, non-deleted element in the same scene — a soft-deleted (`isDeleted: true`) target counts as missing for this purpose (Phase 8.2: a live label must never point at a deleted connector, and vice versa). */
export function findInvalidBindings<T extends ValidatableElement>(elements: readonly T[]): string[] {
  const liveIds = new Set(elements.filter((e) => !e.isDeleted).map((e) => e.id));
  const problems: string[] = [];
  for (const el of elements) {
    if (el.isDeleted) continue;
    if (el.containerId && !liveIds.has(el.containerId)) {
      problems.push(`${el.id}: containerId "${el.containerId}" does not exist`);
    }
    if (el.startBinding && !liveIds.has(el.startBinding.elementId)) {
      problems.push(`${el.id}: startBinding "${el.startBinding.elementId}" does not exist`);
    }
    if (el.endBinding && !liveIds.has(el.endBinding.elementId)) {
      problems.push(`${el.id}: endBinding "${el.endBinding.elementId}" does not exist`);
    }
    for (const bound of el.boundElements ?? []) {
      if (!liveIds.has(bound.id)) {
        problems.push(`${el.id}: boundElements references "${bound.id}" which does not exist`);
      }
    }
  }
  return problems;
}

/** An arrow with a `startBinding`/`endBinding` is "orphaned" if the shape it claims to bind to doesn't list it back in its own `boundElements` — the relationship must be reciprocal for Excalidraw to treat the connection as live. Deleted elements are skipped on both sides. */
export function findOrphanConnectors<T extends ValidatableElement>(elements: readonly T[]): string[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const problems: string[] = [];
  for (const el of elements) {
    if (el.type !== "arrow" || el.isDeleted) continue;
    for (const binding of [el.startBinding, el.endBinding]) {
      if (!binding) continue;
      const target = byId.get(binding.elementId);
      if (target?.isDeleted) continue;
      const backReference = target?.boundElements?.some((b) => b.id === el.id && b.type === "arrow");
      if (!backReference) {
        problems.push(`${el.id}: bound to "${binding.elementId}" but that element doesn't list it back in boundElements`);
      }
    }
  }
  return problems;
}

const VALID_TEXT_CONTAINER_TYPES = new Set(["rectangle", "diamond", "ellipse", "arrow"]);

/** A bound text's `containerId` must reference an element of a real Excalidraw container type (`rectangle`/`diamond`/`ellipse`/`arrow`) — a text bound to another text, an image, or a frame is never a valid Excalidraw relationship. */
export function findLabelsOnInvalidContainerType<T extends ValidatableElement>(elements: readonly T[]): string[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const problems: string[] = [];
  for (const el of elements) {
    if (el.type !== "text" || !el.containerId || el.isDeleted) continue;
    const container = byId.get(el.containerId);
    if (container && !VALID_TEXT_CONTAINER_TYPES.has(container.type)) {
      problems.push(`${el.id}: containerId "${el.containerId}" is a "${container.type}", not a valid text container`);
    }
  }
  return problems;
}

/** A container can have at most one live bound text — two non-deleted text elements both claiming the same `containerId` is always an authoring/mutation bug (Phase 8.2's `setConnectorLabel` upserts in place specifically to avoid this). */
export function findDuplicateContainerLabels<T extends ValidatableElement>(elements: readonly T[]): string[] {
  const counts = new Map<string, number>();
  for (const el of elements) {
    if (el.type !== "text" || !el.containerId || el.isDeleted) continue;
    counts.set(el.containerId, (counts.get(el.containerId) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count > 1).map(([containerId]) => containerId);
}

/** A connector must never bind its start and end to the same element — a real authoring bug, not a valid (zero-length) relationship. */
export function findSelfBoundConnectors<T extends ValidatableElement>(elements: readonly T[]): string[] {
  return elements
    .filter((el) => el.type === "arrow" && el.startBinding && el.endBinding && el.startBinding.elementId === el.endBinding.elementId)
    .map((el) => el.id);
}

/** A shape's `boundElements` must list a given connector id at most once — Excalidraw itself only ever writes one reciprocal record per real binding, so a duplicate is always an authoring bug (e.g. `bindConnector` called twice for the same arrow/shape pair). */
export function findDuplicateBoundElementReferences<T extends ValidatableElement>(elements: readonly T[]): string[] {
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
export function findEmptyTextLabels<T extends ValidatableElement>(elements: readonly T[]): string[] {
  return elements.filter((el) => el.type === "text" && (!el.text || el.text.trim().length === 0)).map((el) => el.id);
}

/** Every shape/frame must have positive width and height — a zero/negative-sized element renders invisibly and is always an authoring mistake here. */
export function findInvalidDimensions<T extends ValidatableElement>(elements: readonly T[]): string[] {
  return elements
    .filter((el) => el.type !== "text" && el.type !== "arrow")
    .filter((el) => !(typeof el.width === "number" && el.width > 0 && typeof el.height === "number" && el.height > 0))
    .map((el) => el.id);
}

/** Every element must stay within a generous but real bounding box — catches an off-by-one-zero coordinate typo that would otherwise place a shape miles off any reasonable canvas viewport. */
export function findOutOfBoundsElements<T extends ValidatableElement>(
  elements: readonly T[],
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

function boundsOf(el: ValidatableElement): { x: number; y: number; width: number; height: number } {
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
export function findOverlappingPrimaryShapes<T extends ValidatableElement>(elements: readonly T[]): [string, string][] {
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
  labelsOnInvalidContainerType: string[];
  duplicateContainerLabels: string[];
  emptyTextLabels: string[];
  invalidDimensions: string[];
  outOfBoundsElements: string[];
  overlappingShapes: [string, string][];
}

/** Runs every structural check and returns one combined result — the single entry point template tests (and, via `sceneIntegrity.ts`, canonical-scene tests) should use. */
export function validateScene<T extends ValidatableElement>(elements: readonly T[], bounds?: SceneBoundsLimit): SceneValidationResult {
  const duplicateIds = findDuplicateIds(elements);
  const invalidBindings = findInvalidBindings(elements);
  const orphanConnectors = findOrphanConnectors(elements);
  const selfBoundConnectors = findSelfBoundConnectors(elements);
  const duplicateBoundElementReferences = findDuplicateBoundElementReferences(elements);
  const labelsOnInvalidContainerType = findLabelsOnInvalidContainerType(elements);
  const duplicateContainerLabels = findDuplicateContainerLabels(elements);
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
      labelsOnInvalidContainerType.length === 0 &&
      duplicateContainerLabels.length === 0 &&
      emptyTextLabels.length === 0 &&
      invalidDimensions.length === 0 &&
      outOfBoundsElements.length === 0 &&
      overlappingShapes.length === 0,
    duplicateIds,
    invalidBindings,
    orphanConnectors,
    selfBoundConnectors,
    duplicateBoundElementReferences,
    labelsOnInvalidContainerType,
    duplicateContainerLabels,
    emptyTextLabels,
    invalidDimensions,
    outOfBoundsElements,
    overlappingShapes,
  };
}
