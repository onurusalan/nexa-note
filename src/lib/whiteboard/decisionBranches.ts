/**
 * Phase 8.3 — decision-branch creation: "Add Yes branch" / "Add No
 * branch" / "Add Yes and No branches" / "Add custom branch" for a
 * selected decision node. Deliberately built entirely from existing,
 * already-tested primitives rather than a parallel scene-construction
 * system: `createCard()` for the target node (real bound title text,
 * theme-aware color, design-token dimensions — same as every
 * template's cards), `createConnector()` + `bindConnector()` for the
 * real structural connector (the "decisionBranch" preset already used
 * by Flowchart/Decision Tree), and `setConnectorLabel()` (Phase 8.2)
 * for the real bound label. See docs/WHITEBOARD_CONNECTORS.md "Phase
 * 8.3".
 */

import { SPACING, type ColorFamilyName } from "./designTokens";
import { readTemplateMetadata } from "./templateMetadata";
import { createCard, createConnector, bindConnector, type TemplateElementInput } from "./templateComponents";
import { setConnectorLabel } from "./connectorLabels";

const TARGET_WIDTH = 220;
const TARGET_HEIGHT = 90;

/**
 * A decision node is recognized by real NexaNote template metadata
 * (`customData.nexanote.shapePreset === "decisionNode"`) — the same
 * tag `createDecisionNode()` already applies via `applyShapePreset()`,
 * used by the built-in Flowchart Starter and Decision Tree templates
 * and the Phase 7 "Decision node" component. **Never classifies a
 * diamond as a decision node by shape alone** — an imported or
 * hand-drawn diamond with no NexaNote metadata is correctly rejected,
 * since branch creation is a semantic, not merely visual, operation.
 */
export function isDecisionNode(element: { customData?: Record<string, unknown> } | undefined | null): boolean {
  if (!element) return false;
  const meta = readTemplateMetadata(element);
  return meta?.role === "shape" && meta.shapePreset === "decisionNode";
}

export type BranchOrientation = "horizontal" | "vertical";
export type BranchKind = "yes" | "no" | "custom";

/**
 * Looks at every real structural connector already touching this
 * decision node and classifies each by whether the connected node
 * sits predominantly to the side (horizontal) or above/below
 * (vertical) of it. Majority wins; a tie or no existing connectors at
 * all falls back to horizontal — the documented default rule, not an
 * arbitrary single-pixel comparison.
 */
export function detectOrientation(elements: readonly TemplateElementInput[], decisionNodeId: string): BranchOrientation {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const decisionNode = byId.get(decisionNodeId);
  if (!decisionNode) return "horizontal";
  const centerOf = (el: TemplateElementInput) => ({ x: el.x + (el.width ?? 0) / 2, y: el.y + (el.height ?? 0) / 2 });
  const decisionCenter = centerOf(decisionNode);

  let horizontalVotes = 0;
  let verticalVotes = 0;
  for (const el of elements) {
    if (el.type !== "arrow" || !el.startBinding || !el.endBinding) continue;
    const otherId = el.startBinding.elementId === decisionNodeId ? el.endBinding.elementId : el.endBinding.elementId === decisionNodeId ? el.startBinding.elementId : null;
    if (!otherId) continue;
    const other = byId.get(otherId);
    if (!other) continue;
    const otherCenter = centerOf(other);
    const dx = Math.abs(otherCenter.x - decisionCenter.x);
    const dy = Math.abs(otherCenter.y - decisionCenter.y);
    if (dx >= dy) horizontalVotes += 1;
    else verticalVotes += 1;
  }
  return verticalVotes > horizontalVotes ? "vertical" : "horizontal";
}

function boxesOverlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Elements a new branch target must not land on top of — shapes, images, and frames; text/arrows are never collision obstacles by themselves (a label or connector line overlapping is not a meaningful visual collision). */
function collisionObstacles(elements: readonly TemplateElementInput[]): TemplateElementInput[] {
  return elements.filter((el) => !el.isDeleted && (el.type === "rectangle" || el.type === "diamond" || el.type === "ellipse" || el.type === "frame"));
}

/**
 * A bounded, deterministic search for a branch target's position: try
 * the preferred lane offset, then one and two extra spacing units
 * further out, then the opposite lane, then a fixed viewport-relative
 * fallback — never an unbounded search, and always the same result
 * for the same scene (no randomness, no timing dependence).
 */
export function findSafeBranchPosition(
  elements: readonly TemplateElementInput[],
  decisionNode: TemplateElementInput,
  preferred: { x: number; y: number },
  alternate: { x: number; y: number },
  width = TARGET_WIDTH,
  height = TARGET_HEIGHT,
): { x: number; y: number } {
  const obstacles = collisionObstacles(elements).filter((el) => el.id !== decisionNode.id);
  const candidates = [
    preferred,
    { x: preferred.x + Math.sign(preferred.x - decisionNode.x) * SPACING.sectionGap || preferred.x, y: preferred.y },
    { x: preferred.x, y: preferred.y + Math.sign(preferred.y - decisionNode.y) * SPACING.sectionGap || preferred.y },
    alternate,
    { x: decisionNode.x + (decisionNode.width ?? 0) + SPACING.sectionGap * 3, y: decisionNode.y },
  ];
  for (const candidate of candidates) {
    const box = { x: candidate.x, y: candidate.y, width, height };
    if (!obstacles.some((obstacle) => boxesOverlap(box, { x: obstacle.x, y: obstacle.y, width: obstacle.width ?? 0, height: obstacle.height ?? 0 }))) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

export interface CreateBranchOptions {
  elements: readonly TemplateElementInput[];
  decisionNodeId: string;
  kind: BranchKind;
  /** Connector label text — "Yes"/"No" for the built-in kinds, required (non-empty, trimmed) custom text for `kind: "custom"`. */
  labelText: string;
  /** Which of the two lanes this branch occupies, when creating one of a pair — affects placement only. */
  lane: "primary" | "secondary";
  orientation: BranchOrientation;
  targetColorFamily?: ColorFamilyName;
  /** Caller-supplied unique id prefix (e.g. a fresh `crypto.randomUUID()`) — kept as a parameter rather than generated internally so this stays a pure, deterministic, unit-testable function. */
  idPrefix: string;
  /** Default target node text — "Continue" for Yes, "Alternative path" for No, or caller-supplied for a custom branch. */
  targetText: string;
}

export interface CreateBranchResult {
  elements: TemplateElementInput[];
  changedCount: number;
  targetNodeId: string | null;
  connectorId: string | null;
  error: "not-decision-node" | "empty-label" | null;
}

/**
 * Builds one complete branch — target node, real bound structural
 * connector (the "decisionBranch" preset), and a real bound label —
 * and returns a brand-new elements array with everything appended and
 * every reciprocal reference (`boundElements` on the decision node,
 * on the target, and on the connector's label relationship) already
 * wired. Returns the *same* input array (by reference,
 * `changedCount: 0`) and a non-null `error` for any invalid input —
 * never a partially-built branch.
 */
export function createDecisionBranch(options: CreateBranchOptions): CreateBranchResult {
  const { elements, decisionNodeId, labelText, lane, orientation, targetColorFamily = "blue", idPrefix, targetText } = options;
  const decisionNode = elements.find((el) => el.id === decisionNodeId);
  if (!isDecisionNode(decisionNode)) {
    return { elements: elements as TemplateElementInput[], changedCount: 0, targetNodeId: null, connectorId: null, error: "not-decision-node" };
  }
  const trimmedLabel = labelText.trim();
  if (trimmedLabel.length === 0) {
    return { elements: elements as TemplateElementInput[], changedCount: 0, targetNodeId: null, connectorId: null, error: "empty-label" };
  }

  const node = decisionNode!;
  const laneSign = lane === "primary" ? 1 : -1;
  const centerX = node.x + (node.width ?? 0) / 2;
  const centerY = node.y + (node.height ?? 0) / 2;

  // Horizontal: branches extend to the right, in an upper/lower lane.
  // Vertical: branches extend downward, in a left/right lane. Both
  // documented in docs/WHITEBOARD_CONNECTORS.md "Phase 8.3".
  const preferred =
    orientation === "horizontal"
      ? { x: node.x + (node.width ?? 0) + SPACING.sectionGap, y: centerY + laneSign * (SPACING.groupGap + TARGET_HEIGHT / 2) - TARGET_HEIGHT / 2 }
      : { x: centerX + laneSign * (SPACING.groupGap + TARGET_WIDTH / 2) - TARGET_WIDTH / 2, y: node.y + (node.height ?? 0) + SPACING.sectionGap };
  const alternate =
    orientation === "horizontal"
      ? { x: node.x + (node.width ?? 0) + SPACING.sectionGap, y: centerY - laneSign * (SPACING.groupGap + TARGET_HEIGHT / 2) - TARGET_HEIGHT / 2 }
      : { x: centerX - laneSign * (SPACING.groupGap + TARGET_WIDTH / 2) - TARGET_WIDTH / 2, y: node.y + (node.height ?? 0) + SPACING.sectionGap };

  const position = findSafeBranchPosition(elements, node, preferred, alternate);

  const targetId = `${idPrefix}-target`;
  const targetElements = createCard({
    id: targetId,
    x: position.x,
    y: position.y,
    width: TARGET_WIDTH,
    height: TARGET_HEIGHT,
    title: targetText,
    colorFamily: targetColorFamily,
    preset: "secondaryCard",
  });

  const connectorId = `${idPrefix}-arrow`;
  const targetCenterX = position.x + TARGET_WIDTH / 2;
  const targetCenterY = position.y + TARGET_HEIGHT / 2;
  const connectorElements = createConnector(connectorId, [centerX, centerY], [targetCenterX, targetCenterY], "decisionBranch");

  // `bindConnector()` mutates its three elements in place — safe for
  // template authoring (fresh objects nothing else references yet),
  // but the decision node here is a *live* element shared by
  // reference with the caller's scene. Give it (and the freshly built
  // target/connector, which are already private to this call) a
  // shallow copy first so the caller's original array/objects are
  // never touched — this function must stay pure.
  const decisionNodeCopy = { ...node };
  const withNewElements: TemplateElementInput[] = (elements as TemplateElementInput[]).map((el) =>
    el.id === decisionNodeId ? decisionNodeCopy : el,
  );
  withNewElements.push(...targetElements, ...connectorElements);
  bindConnector(withNewElements, connectorId, decisionNodeId, targetId);

  const labeled = setConnectorLabel(withNewElements as never, connectorId, trimmedLabel, "gray");

  return {
    elements: labeled.elements as TemplateElementInput[],
    changedCount: targetElements.length + connectorElements.length + labeled.changedCount,
    targetNodeId: targetId,
    connectorId,
    error: null,
  };
}

/** Default target-node text per branch kind — see docs/WHITEBOARD_CONNECTORS.md "Phase 8.3" for why these are fixed English strings, not localized. */
export function defaultTargetText(kind: BranchKind): string {
  if (kind === "yes") return "Continue";
  if (kind === "no") return "Alternative path";
  return "New step";
}

export function defaultLabelText(kind: "yes" | "no"): string {
  return kind === "yes" ? "Yes" : "No";
}
