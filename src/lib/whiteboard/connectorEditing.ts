/**
 * Phase 8.1 — applying a named connector preset (or reversing
 * direction) to the currently-selected arrow(s) in the live editor.
 * Pure, side-effect-free scene transforms — the same shape as
 * `applyCustomization.ts` and `layoutTools.ts` — so they're testable
 * without Excalidraw and compose with the same
 * `commitSceneTransform()`/`bumpVersion()` integration those already
 * use. See docs/WHITEBOARD_CONNECTORS.md.
 *
 * **Only ever touches arrows in the given selection**, and only ever
 * assigns `strokeColor`/`strokeStyle`/`strokeWidth`/`endArrowhead`/
 * `roundness`/`elbowed` — never `points`/`x`/`y`/bindings/`id`/
 * `boundElements` (except `reverseConnectorDirection`, which
 * necessarily touches geometry and bindings *by definition*, and does
 * so explicitly and only for that one operation).
 */

import { COLOR_FAMILIES, CONNECTOR_PRESETS, type ConnectorPreset, type ConnectorPresetKey } from "./designTokens";

export interface ConnectorElement {
  id: string;
  type: string;
  strokeColor?: string;
  strokeStyle?: "solid" | "dashed" | "dotted";
  strokeWidth?: number;
  endArrowhead?: string | null;
  startArrowhead?: string | null;
  roundness?: { type: number; value?: number } | null;
  elbowed?: boolean;
  points?: readonly (readonly [number, number])[];
  x: number;
  y: number;
  startBinding?: { elementId: string; focus: number; gap: number } | null;
  endBinding?: { elementId: string; focus: number; gap: number } | null;
  [key: string]: unknown;
}

function isArrow(el: ConnectorElement): boolean {
  return el.type === "arrow";
}

export interface ApplyConnectorPresetResult {
  elements: ConnectorElement[];
  changedCount: number;
}

/**
 * Applies `presetKey` to every arrow whose id is in `selectedIds` —
 * every other element (including a non-arrow in the same selection,
 * e.g. a shape selected alongside an arrow) is skipped safely, not
 * treated as an error.
 */
export function applyConnectorPreset(
  elements: readonly ConnectorElement[],
  presetKey: ConnectorPresetKey,
  selectedIds: ReadonlySet<string>,
): ApplyConnectorPresetResult {
  const preset: ConnectorPreset = CONNECTOR_PRESETS[presetKey];
  const family = COLOR_FAMILIES[preset.colorFamily];
  let changedCount = 0;
  const nextElements = elements.map((el) => {
    if (!isArrow(el) || !selectedIds.has(el.id)) return el;
    changedCount += 1;
    return {
      ...el,
      strokeColor: family.accent,
      strokeStyle: preset.strokeStyle,
      strokeWidth: preset.strokeWidth,
      endArrowhead: preset.endArrowhead,
      roundness: preset.roundness ? { type: preset.roundness } : null,
      elbowed: preset.elbowed ?? false,
    };
  });
  return { elements: nextElements, changedCount };
}

export interface ReverseConnectorResult {
  elements: ConnectorElement[];
  changedCount: number;
}

/**
 * Reverses a single arrow's visual direction: swaps `startBinding`/
 * `endBinding` (so the connector's real source/target relationship
 * flips, not just its arrowhead), swaps `startArrowhead`/
 * `endArrowhead`, and re-anchors `points` at the old last point so the
 * geometry stays in the same place while start/end swap. Only arrows
 * are touched; only one arrow is expected per call (reversing a
 * multi-arrow selection at once has no single sensible meaning, so
 * callers should apply this per-arrow, not as a bulk operation like
 * `applyConnectorPreset`).
 */
export function reverseConnectorDirection(elements: readonly ConnectorElement[], arrowId: string): ReverseConnectorResult {
  const nextElements = elements.map((el) => {
    if (el.id !== arrowId || !isArrow(el)) return el;
    const points = el.points ?? [];
    if (points.length < 2) return el;
    const last = points[points.length - 1];
    const newX = el.x + last[0];
    const newY = el.y + last[1];
    const reversedPoints = points.map(([px, py]) => [px - last[0], py - last[1]] as [number, number]).reverse();
    return {
      ...el,
      x: newX,
      y: newY,
      points: reversedPoints,
      startBinding: el.endBinding ?? null,
      endBinding: el.startBinding ?? null,
      startArrowhead: el.endArrowhead ?? null,
      endArrowhead: el.startArrowhead ?? null,
    };
  });
  const changedCount = nextElements.some((el, i) => el !== elements[i]) ? 1 : 0;
  return { elements: nextElements, changedCount };
}
