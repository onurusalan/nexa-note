/**
 * Phase 6: smart layout and spacing tools — pure, Excalidraw-independent
 * geometry transforms over a selection of scene elements (align,
 * distribute, match size, stack, arrange into a grid, "Tidy Selection",
 * and a simple diagram auto-layout). See docs/WHITEBOARD_LAYOUT_TOOLS.md.
 *
 * **Why connector reattachment is handled explicitly here, not left to
 * Excalidraw**: Excalidraw only recomputes a bound arrow's rendered
 * geometry from its `startBinding`/`endBinding` in response to its own
 * interactive drag handlers. A bulk, non-interactive reposition via
 * `updateScene()` (exactly how every function below is applied) moves
 * a shape's `x`/`y` without Excalidraw ever re-deriving the arrow's
 * `points` from the new shape position — the arrow would otherwise
 * visually detach and stay put. `reattachConnectors()` recomputes the
 * position of every arrow whose bound shape(s) are present among the
 * given elements, so "keeps connectors attached" is a real, tested
 * guarantee of the functions below, not an assumption about Excalidraw's
 * own behavior.
 *
 * **Known limitation** (documented, not hidden): reattachment treats
 * every bound shape as a rectangle for anchor-point purposes (a
 * simplification for ellipse/diamond shapes) and always straightens the
 * connector to a single two-point segment between the two shape edges —
 * a hand-routed multi-point connector loses its custom routing when its
 * endpoints move. This matches this module's scope (bulk layout, not
 * connector routing) and is called out in the panel's own copy.
 */

export interface LayoutElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  points?: readonly (readonly [number, number])[];
  startBinding?: { elementId: string; focus: number; gap: number } | null;
  endBinding?: { elementId: string; focus: number; gap: number } | null;
  locked?: boolean;
  containerId?: string | null;
  [key: string]: unknown;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function box(el: LayoutElement): Box {
  return { x: el.x, y: el.y, width: el.width ?? 0, height: el.height ?? 0 };
}

function isArrow(el: LayoutElement): boolean {
  return el.type === "arrow" || el.type === "line";
}

/** Elements eligible for layout: in-scope, unlocked, non-connector shapes. Connectors are repositioned only via `reattachConnectors`, never directly aligned/distributed. */
function layoutable(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  return elements.filter((el) => ids.has(el.id) && !el.locked && !isArrow(el));
}

function withMoved(elements: readonly LayoutElement[], moves: ReadonlyMap<string, { x: number; y: number }>): LayoutElement[] {
  if (moves.size === 0) return elements as LayoutElement[];
  const moved = elements.map((el) => {
    const move = moves.get(el.id);
    return move ? { ...el, x: move.x, y: move.y } : el;
  });
  return reattachConnectors(moved);
}

// ---- Align ----

export function alignLeft(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const minX = Math.min(...targets.map((el) => box(el).x));
  const moves = new Map(targets.map((el) => [el.id, { x: minX, y: el.y }]));
  return withMoved(elements, moves);
}

export function alignRight(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const maxRight = Math.max(...targets.map((el) => box(el).x + box(el).width));
  const moves = new Map(targets.map((el) => [el.id, { x: maxRight - box(el).width, y: el.y }]));
  return withMoved(elements, moves);
}

export function alignHorizontalCenters(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const centers = targets.map((el) => box(el).x + box(el).width / 2);
  const target = (Math.min(...centers) + Math.max(...centers)) / 2;
  const moves = new Map(targets.map((el) => [el.id, { x: target - box(el).width / 2, y: el.y }]));
  return withMoved(elements, moves);
}

export function alignTop(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const minY = Math.min(...targets.map((el) => box(el).y));
  const moves = new Map(targets.map((el) => [el.id, { x: el.x, y: minY }]));
  return withMoved(elements, moves);
}

export function alignBottom(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const maxBottom = Math.max(...targets.map((el) => box(el).y + box(el).height));
  const moves = new Map(targets.map((el) => [el.id, { x: el.x, y: maxBottom - box(el).height }]));
  return withMoved(elements, moves);
}

export function alignVerticalCenters(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const centers = targets.map((el) => box(el).y + box(el).height / 2);
  const target = (Math.min(...centers) + Math.max(...centers)) / 2;
  const moves = new Map(targets.map((el) => [el.id, { x: el.x, y: target - box(el).height / 2 }]));
  return withMoved(elements, moves);
}

// ---- Distribute (equal gaps) ----

export function distributeHorizontally(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 3) return elements as LayoutElement[];
  const sorted = [...targets].sort((a, b) => box(a).x - box(b).x);
  const first = box(sorted[0]);
  const last = box(sorted[sorted.length - 1]);
  const totalWidth = sorted.reduce((sum, el) => sum + box(el).width, 0);
  const span = last.x + last.width - first.x;
  const gap = (span - totalWidth) / (sorted.length - 1);
  const moves = new Map<string, { x: number; y: number }>();
  let cursor = first.x;
  for (const el of sorted) {
    moves.set(el.id, { x: cursor, y: el.y });
    cursor += box(el).width + gap;
  }
  return withMoved(elements, moves);
}

export function distributeVertically(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 3) return elements as LayoutElement[];
  const sorted = [...targets].sort((a, b) => box(a).y - box(b).y);
  const first = box(sorted[0]);
  const last = box(sorted[sorted.length - 1]);
  const totalHeight = sorted.reduce((sum, el) => sum + box(el).height, 0);
  const span = last.y + last.height - first.y;
  const gap = (span - totalHeight) / (sorted.length - 1);
  const moves = new Map<string, { x: number; y: number }>();
  let cursor = first.y;
  for (const el of sorted) {
    moves.set(el.id, { x: el.x, y: cursor });
    cursor += box(el).height + gap;
  }
  return withMoved(elements, moves);
}

// ---- Match size ----

export function matchWidth(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const width = Math.max(...targets.map((el) => box(el).width));
  const targetIds = new Set(targets.map((el) => el.id));
  const resized = elements.map((el) => (targetIds.has(el.id) ? { ...el, width } : el));
  return reattachConnectors(resized);
}

export function matchHeight(elements: readonly LayoutElement[], ids: ReadonlySet<string>): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const height = Math.max(...targets.map((el) => box(el).height));
  const targetIds = new Set(targets.map((el) => el.id));
  const resized = elements.map((el) => (targetIds.has(el.id) ? { ...el, height } : el));
  return reattachConnectors(resized);
}

// ---- Stack ----

const DEFAULT_GAP = 24;

export function stackHorizontally(elements: readonly LayoutElement[], ids: ReadonlySet<string>, gap = DEFAULT_GAP): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const sorted = [...targets].sort((a, b) => box(a).x - box(b).x);
  const top = Math.min(...sorted.map((el) => box(el).y));
  const moves = new Map<string, { x: number; y: number }>();
  let cursor = box(sorted[0]).x;
  for (const el of sorted) {
    moves.set(el.id, { x: cursor, y: top });
    cursor += box(el).width + gap;
  }
  return withMoved(elements, moves);
}

export function stackVertically(elements: readonly LayoutElement[], ids: ReadonlySet<string>, gap = DEFAULT_GAP): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const sorted = [...targets].sort((a, b) => box(a).y - box(b).y);
  const left = Math.min(...sorted.map((el) => box(el).x));
  const moves = new Map<string, { x: number; y: number }>();
  let cursor = box(sorted[0]).y;
  for (const el of sorted) {
    moves.set(el.id, { x: left, y: cursor });
    cursor += box(el).height + gap;
  }
  return withMoved(elements, moves);
}

// ---- Grid ----

export function arrangeGrid(
  elements: readonly LayoutElement[],
  ids: ReadonlySet<string>,
  columns: number,
  gap = DEFAULT_GAP,
): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2 || columns < 1) return elements as LayoutElement[];
  // Reading order: top-to-bottom, then left-to-right within a row band.
  const sorted = [...targets].sort((a, b) => box(a).y - box(b).y || box(a).x - box(b).x);
  const cellWidth = Math.max(...sorted.map((el) => box(el).width));
  const cellHeight = Math.max(...sorted.map((el) => box(el).height));
  const originX = Math.min(...sorted.map((el) => box(el).x));
  const originY = Math.min(...sorted.map((el) => box(el).y));
  const moves = new Map<string, { x: number; y: number }>();
  sorted.forEach((el, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    moves.set(el.id, {
      x: originX + col * (cellWidth + gap),
      y: originY + row * (cellHeight + gap),
    });
  });
  return withMoved(elements, moves);
}

/** "Tidy Selection" — a one-action cleanup: arrange the selection into a grid sized to fit roughly square, preserving reading order (top-to-bottom, left-to-right), spaced evenly, without changing element sizes. */
export function tidySelection(elements: readonly LayoutElement[], ids: ReadonlySet<string>, gap = DEFAULT_GAP): LayoutElement[] {
  const targets = layoutable(elements, ids);
  if (targets.length < 2) return elements as LayoutElement[];
  const columns = Math.max(1, Math.ceil(Math.sqrt(targets.length)));
  return arrangeGrid(elements, ids, columns, gap);
}

// ---- Connector reattachment ----

function pointOnRectEdge(centerX: number, centerY: number, halfW: number, halfH: number, towardX: number, towardY: number): { x: number; y: number } {
  const dx = towardX - centerX;
  const dy = towardY - centerY;
  if (dx === 0 && dy === 0) return { x: centerX, y: centerY };
  const tx = dx !== 0 ? Math.abs(halfW / dx) : Infinity;
  const ty = dy !== 0 ? Math.abs(halfH / dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: centerX + dx * t, y: centerY + dy * t };
}

/**
 * Recomputes every bound arrow's geometry from its (possibly
 * just-moved) bound shapes' current boxes, **and** recenters any
 * bound connector label (a text element with `containerId` pointing
 * at that arrow — see `connectorLabels.ts`) on the arrow's new
 * midpoint. Arrows with no binding, or whose bound shape isn't
 * present in `elements`, are returned unchanged — same for a label
 * whose arrow didn't move.
 *
 * The label repositioning is not optional/best-effort: Excalidraw
 * only recalculates a bound text's rendered position from its
 * container in response to its own interactive drag handlers, the
 * exact same gap this function already closes for arrow-to-shape
 * bindings (see this module's own doc comment) — a raw `updateScene()`
 * geometry change would otherwise leave a connector label visually
 * stranded at the arrow's old midpoint.
 */
export function reattachConnectors(elements: readonly LayoutElement[]): LayoutElement[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const newMidpoints = new Map<string, { x: number; y: number }>();

  const repositionedArrows = elements.map((el) => {
    if (!isArrow(el) || (!el.startBinding && !el.endBinding)) return el;
    const startEl = el.startBinding ? byId.get(el.startBinding.elementId) : undefined;
    const endEl = el.endBinding ? byId.get(el.endBinding.elementId) : undefined;
    if (!startEl && !endEl) return el;

    const startBox = startEl ? box(startEl) : null;
    const endBox = endEl ? box(endEl) : null;
    const startCenter = startBox ? { x: startBox.x + startBox.width / 2, y: startBox.y + startBox.height / 2 } : { x: el.x, y: el.y };
    const endCenter = endBox
      ? { x: endBox.x + endBox.width / 2, y: endBox.y + endBox.height / 2 }
      : { x: el.x + (el.points?.[el.points.length - 1]?.[0] ?? 0), y: el.y + (el.points?.[el.points.length - 1]?.[1] ?? 0) };

    const startGap = el.startBinding?.gap ?? 4;
    const endGap = el.endBinding?.gap ?? 4;
    const start = startBox
      ? offsetTowards(pointOnRectEdge(startCenter.x, startCenter.y, startBox.width / 2, startBox.height / 2, endCenter.x, endCenter.y), endCenter, startGap)
      : startCenter;
    const end = endBox
      ? offsetTowards(pointOnRectEdge(endCenter.x, endCenter.y, endBox.width / 2, endBox.height / 2, startCenter.x, startCenter.y), startCenter, endGap)
      : endCenter;

    newMidpoints.set(el.id, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });

    return {
      ...el,
      x: start.x,
      y: start.y,
      points: [
        [0, 0],
        [end.x - start.x, end.y - start.y],
      ] as [number, number][],
      width: Math.abs(end.x - start.x),
      height: Math.abs(end.y - start.y),
    };
  });

  if (newMidpoints.size === 0) return repositionedArrows;
  return repositionedArrows.map((el) => {
    const containerId = el.containerId ?? undefined;
    if (el.type !== "text" || !containerId) return el;
    const midpoint = newMidpoints.get(containerId);
    if (!midpoint) return el;
    const width = el.width ?? 0;
    const height = el.height ?? 0;
    return { ...el, x: midpoint.x - width / 2, y: midpoint.y - height / 2 };
  });
}

function offsetTowards(point: { x: number; y: number }, away: { x: number; y: number }, gap: number): { x: number; y: number } {
  const dx = away.x - point.x;
  const dy = away.y - point.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return point;
  return { x: point.x + (dx / len) * gap, y: point.y + (dy / len) * gap };
}

// ---- Diagram auto-layout ----

export type DiagramDirection = "horizontal" | "vertical";

export interface DiagramLayoutResult {
  elements: LayoutElement[];
  applied: boolean;
  /** Set when `applied` is false — why the selection wasn't eligible. */
  limitation?: string;
}

/**
 * Arranges a selection into layered flow (top-to-bottom or
 * left-to-right) based on its arrow connections — a real graph layout,
 * only for selections that actually form a valid graph: every arrow in
 * the selection must bind two selected, non-connector shapes at both
 * ends, and the resulting graph must be acyclic. Anything else (stray
 * arrows, cycles, unbound connectors) is left completely untouched and
 * reported via `limitation` rather than silently producing a
 * best-effort/misleading layout.
 */
export function layoutDiagram(
  elements: readonly LayoutElement[],
  ids: ReadonlySet<string>,
  direction: DiagramDirection,
  gap = DEFAULT_GAP,
): DiagramLayoutResult {
  const nodes = layoutable(elements, ids);
  if (nodes.length < 2) {
    return { elements: elements as LayoutElement[], applied: false, limitation: "Select at least two shapes connected by arrows." };
  }
  const nodeIds = new Set(nodes.map((el) => el.id));
  const arrows = elements.filter((el) => ids.has(el.id) && isArrow(el));
  const edges: { from: string; to: string }[] = [];
  for (const arrow of arrows) {
    const from = arrow.startBinding?.elementId;
    const to = arrow.endBinding?.elementId;
    if (!from || !to) {
      return { elements: elements as LayoutElement[], applied: false, limitation: "Every connector in the selection must be bound to a shape at both ends." };
    }
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      return { elements: elements as LayoutElement[], applied: false, limitation: "Every connector must connect two selected shapes." };
    }
    edges.push({ from, to });
  }

  const layer = computeLayers(nodeIds, edges);
  if (!layer) {
    return { elements: elements as LayoutElement[], applied: false, limitation: "The selection contains a cycle — diagram layout only supports acyclic flows." };
  }

  const byLayer = new Map<number, LayoutElement[]>();
  for (const node of nodes) {
    const l = layer.get(node.id) ?? 0;
    const arr = byLayer.get(l) ?? [];
    arr.push(node);
    byLayer.set(l, arr);
  }

  const originX = Math.min(...nodes.map((el) => box(el).x));
  const originY = Math.min(...nodes.map((el) => box(el).y));
  const moves = new Map<string, { x: number; y: number }>();
  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  let mainAxisCursor = direction === "horizontal" ? originX : originY;
  for (const l of layers) {
    const layerNodes = (byLayer.get(l) ?? []).sort((a, b) => box(a).x - box(b).x || box(a).y - box(b).y);
    const mainAxisSize = Math.max(
      ...layerNodes.map((el) => (direction === "horizontal" ? box(el).width : box(el).height)),
    );
    let crossAxisCursor = direction === "horizontal" ? originY : originX;
    for (const node of layerNodes) {
      if (direction === "horizontal") {
        moves.set(node.id, { x: mainAxisCursor, y: crossAxisCursor });
        crossAxisCursor += box(node).height + gap;
      } else {
        moves.set(node.id, { x: crossAxisCursor, y: mainAxisCursor });
        crossAxisCursor += box(node).width + gap;
      }
    }
    mainAxisCursor += mainAxisSize + gap;
  }

  return { elements: withMoved(elements, moves), applied: true };
}

function computeLayers(nodeIds: ReadonlySet<string>, edges: { from: string; to: string }[]): Map<string, number> | null {
  const indegree = new Map<string, number>([...nodeIds].map((id) => [id, 0]));
  const adjacency = new Map<string, string[]>([...nodeIds].map((id) => [id, []]));
  for (const { from, to } of edges) {
    adjacency.get(from)?.push(to);
    indegree.set(to, (indegree.get(to) ?? 0) + 1);
  }
  const layer = new Map<string, number>();
  let frontier = [...nodeIds].filter((id) => (indegree.get(id) ?? 0) === 0);
  if (frontier.length === 0) return null; // every node has an incoming edge: definitely cyclic
  let currentLayer = 0;
  const remaining = new Map(indegree);
  let visited = 0;
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const id of frontier) {
      layer.set(id, currentLayer);
      visited += 1;
      for (const neighbor of adjacency.get(id) ?? []) {
        const remainingIndegree = (remaining.get(neighbor) ?? 0) - 1;
        remaining.set(neighbor, remainingIndegree);
        if (remainingIndegree === 0) next.push(neighbor);
      }
    }
    frontier = next;
    currentLayer += 1;
  }
  return visited === nodeIds.size ? layer : null; // fewer than all nodes visited: a cycle exists among the rest
}
