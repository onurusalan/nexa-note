/**
 * Phase 8.2 — reliable connector labels: a real, structurally bound
 * Excalidraw text element on an arrow, not visually-attached but
 * unrelated free-floating text. See docs/WHITEBOARD_CONNECTORS.md
 * "Phase 8.2" for the capability audit this is built from.
 *
 * **Capability, verified from the installed package's own type
 * declarations, not assumed**: `ExcalidrawTextContainer = ...
 * | ExcalidrawArrowElement` — an arrow is a first-class bound-text
 * container in this Excalidraw version, using exactly the same
 * `containerId`/`boundElements` relationship a card's bound title
 * already uses. Excalidraw's own data model has no native "start
 * label" / "end label" concept — a container holds at most one bound
 * text element — so this module deliberately implements one reliable
 * middle label per connector and nothing else. See
 * `WhiteboardConnectorPanel.tsx` for why no start/end label controls
 * are exposed.
 */

import { COLOR_FAMILIES, TYPOGRAPHY, type ColorFamilyName } from "./designTokens";
import { estimateTextSize } from "./templateComponents";

export const QUICK_CONNECTOR_LABELS: readonly string[] = [
  "Yes",
  "No",
  "Optional",
  "Required",
  "Depends on",
  "Data",
  "Request",
  "Response",
  "Success",
  "Failure",
];

export interface LabelElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  strokeColor?: string;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  containerId?: string | null;
  boundElements?: { id: string; type: "text" | "arrow" }[] | null;
  points?: readonly (readonly [number, number])[];
  isDeleted?: boolean;
  [key: string]: unknown;
}

function isArrow(el: LabelElement): boolean {
  return el.type === "arrow";
}

function arrowMidpoint(arrow: LabelElement): { x: number; y: number } {
  const points = arrow.points ?? [
    [0, 0],
    [0, 0],
  ];
  const last = points[points.length - 1];
  return { x: arrow.x + last[0] / 2, y: arrow.y + last[1] / 2 };
}

function existingLabelId(elements: readonly LabelElement[], arrowId: string): string | null {
  const existing = elements.find((el) => el.type === "text" && el.containerId === arrowId && !el.isDeleted);
  return existing?.id ?? null;
}

export interface ConnectorLabelResult {
  elements: LabelElement[];
  changedCount: number;
}

/**
 * Adds a label to `arrowId`, or edits its existing one in place if
 * one is already there — the panel exposes this as a single "Add /
 * edit label" action rather than two separate flows, since the
 * underlying operation (upsert exactly one bound text) is the same
 * either way. Not exposed for a non-arrow id, or an arrow not present
 * in `elements`.
 */
export function setConnectorLabel(
  elements: readonly LabelElement[],
  arrowId: string,
  text: string,
  colorFamily: ColorFamilyName = "gray",
): ConnectorLabelResult {
  const arrow = elements.find((el) => el.id === arrowId && isArrow(el));
  if (!arrow || text.trim().length === 0) return { elements: elements as LabelElement[], changedCount: 0 };

  const token = TYPOGRAPHY.caption;
  const { width, height } = estimateTextSize(text, token.fontSize);
  const midpoint = arrowMidpoint(arrow);
  const family = COLOR_FAMILIES[colorFamily];
  const existingId = existingLabelId(elements, arrowId);
  const labelId = existingId ?? `${arrowId}-label`;

  const labelElement: LabelElement = {
    id: labelId,
    type: "text",
    x: midpoint.x - width / 2,
    y: midpoint.y - height / 2,
    width,
    height,
    text,
    fontSize: token.fontSize,
    fontFamily: token.fontFamily,
    strokeColor: family.primaryText,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: arrowId,
  };

  let found = false;
  const nextElements = elements.map((el) => {
    if (el.id === labelId) {
      found = true;
      return labelElement;
    }
    if (el.id === arrowId) {
      const boundElements = el.boundElements ?? [];
      const alreadyBound = boundElements.some((b) => b.id === labelId && b.type === "text");
      return alreadyBound ? el : { ...el, boundElements: [...boundElements, { id: labelId, type: "text" as const }] };
    }
    return el;
  });

  if (found) return { elements: nextElements, changedCount: 1 };
  return { elements: [...nextElements, labelElement], changedCount: 1 };
}

/**
 * Removes `arrowId`'s bound label, if it has one — soft-deletes the
 * text element (`isDeleted: true`, Excalidraw's own convention,
 * confirmed via the installed package's `_ExcalidrawElementBase`
 * declaring `isDeleted: boolean`) and drops the reciprocal
 * `boundElements` entry on the arrow, so neither side keeps a
 * dangling reference to the other.
 */
export function removeConnectorLabel(elements: readonly LabelElement[], arrowId: string): ConnectorLabelResult {
  const labelId = existingLabelId(elements, arrowId);
  if (!labelId) return { elements: elements as LabelElement[], changedCount: 0 };

  const nextElements = elements.map((el) => {
    if (el.id === labelId) return { ...el, isDeleted: true };
    if (el.id === arrowId) {
      return { ...el, boundElements: (el.boundElements ?? []).filter((b) => !(b.id === labelId && b.type === "text")) };
    }
    return el;
  });
  return { elements: nextElements, changedCount: 1 };
}
