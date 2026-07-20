/**
 * Template-construction component library — the "how" that consumes
 * `designTokens.ts`'s "what" to build real, correctly-bound,
 * immediately-editable Excalidraw element groups. Every built-in
 * template redesign in this session is built from these functions
 * rather than hand-placing raw rectangles/text, so all 20 templates
 * share one consistent construction pattern. See
 * docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md.
 *
 * **Bound text, not overlaid text**: a "card" here is a container
 * shape with its title as a *bound* text element (`containerId` on
 * the text, `boundElements` on the shape) — the same relationship
 * Excalidraw's own UI creates when you double-click a shape to label
 * it. This is a real, deliberate upgrade over the original templates'
 * pattern of a free-floating text element positioned on top of an
 * unrelated shape: a bound label auto-centers, auto-wraps, and is
 * editable by double-clicking the shape itself — "immediately
 * editable" in the same sense the directive asks for, not just
 * visually similar to it.
 *
 * **No dependency on `@excalidraw/excalidraw`**: exactly like the
 * original `templates.ts`, every function here returns plain data
 * objects. Excalidraw's own `restore()` (already called whenever any
 * scene loads) fills in every property not specified — these
 * functions only ever set the properties that actually matter.
 */

import {
  COLOR_FAMILIES,
  CONNECTOR_PRESETS,
  SHAPE_PRESETS,
  SPACING,
  TYPOGRAPHY,
  type ColorFamilyName,
  type ConnectorPresetKey,
  type ShapePresetKey,
  type TypographyKey,
} from "./designTokens";
import { tagWithTemplateMetadata } from "./templateMetadata";

export interface TemplateElementInput {
  type: "rectangle" | "ellipse" | "diamond" | "text" | "arrow" | "frame" | "line";
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  strokeColor?: string;
  backgroundColor?: string;
  points?: readonly (readonly [number, number])[];
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  roundness?: { type: number; value?: number } | null;
  strokeWidth?: number;
  fillStyle?: "solid" | "hachure" | "cross-hatch";
  roughness?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  startArrowhead?: "arrow" | "triangle" | "dot" | null;
  endArrowhead?: "arrow" | "triangle" | "dot" | null;
  containerId?: string;
  boundElements?: { id: string; type: "text" | "arrow" }[];
  startBinding?: { elementId: string; focus: number; gap: number };
  endBinding?: { elementId: string; focus: number; gap: number };
  name?: string | null;
  /** Excalidraw's own host-metadata field — how the customization panel (Phase 5) finds template-built elements and their original style. See `templateMetadata.ts`. */
  customData?: Record<string, unknown>;
  /** Excalidraw's own soft-delete convention (`_ExcalidrawElementBase.isDeleted`) — used by connector-label removal (Phase 8.2), never by template authoring itself. */
  isDeleted?: boolean;
}

/**
 * Reverse-looks-up which color family + text role a hex color came
 * from, by scanning `COLOR_FAMILIES` — lets `createText`/
 * `createWrappedText` tag their output with real template metadata
 * without every one of their ~15 call sites needing to additionally
 * pass a family name alongside the resolved color they already
 * compute (`family.primaryText`/`family.secondaryText`). Returns
 * `null` for a color that isn't a known family role (e.g. a raw
 * `"#ffffff"` used for a badge-on-dark-fill) — those elements simply
 * aren't tagged, which is correct: there's no real "original family"
 * to record for them.
 */
function resolveColorRole(color: string): { colorFamily: ColorFamilyName; colorRole: "primaryText" | "secondaryText" } | null {
  for (const [name, family] of Object.entries(COLOR_FAMILIES) as [ColorFamilyName, (typeof COLOR_FAMILIES)[ColorFamilyName]][]) {
    if (family.primaryText === color) return { colorFamily: name, colorRole: "primaryText" };
    if (family.secondaryText === color) return { colorFamily: name, colorRole: "secondaryText" };
  }
  return null;
}

function tagTextIfKnownRole(
  element: TemplateElementInput,
  color: string,
  typographyKey: TypographyKey,
): TemplateElementInput {
  const resolved = resolveColorRole(color);
  if (!resolved) return element;
  return tagWithTemplateMetadata(element, {
    version: 1,
    role: "text",
    originalColorFamily: resolved.colorFamily,
    colorRole: resolved.colorRole,
    typographyKey,
  });
}

/** Excalidraw's own "adaptive radius" roundness algorithm id — used whenever a preset specifies a numeric `roundness`. */
const ADAPTIVE_RADIUS_TYPE = 3;

function toRoundness(value: number | null): { type: number; value?: number } | null {
  if (value === null) return null;
  return { type: ADAPTIVE_RADIUS_TYPE, value };
}

/** Applies a shape preset's tokens onto a base shape element. */
function applyShapePreset(
  base: Omit<TemplateElementInput, "backgroundColor" | "strokeColor" | "roundness" | "strokeWidth" | "fillStyle" | "roughness">,
  presetKey: ShapePresetKey,
  colorFamilyOverride?: ColorFamilyName,
): TemplateElementInput {
  const preset = SHAPE_PRESETS[presetKey];
  const colorFamily = colorFamilyOverride ?? preset.colorFamily;
  const family = COLOR_FAMILIES[colorFamily];
  return tagWithTemplateMetadata(
    {
      ...base,
      backgroundColor: family.background,
      strokeColor: family.border,
      roundness: toRoundness(preset.roundness),
      strokeWidth: preset.strokeWidth,
      fillStyle: preset.fillStyle,
      roughness: preset.roughness,
    },
    { version: 1, role: "shape", originalColorFamily: colorFamily, shapePreset: presetKey },
  );
}

/**
 * A rough but deterministic single-line text width estimate (average
 * glyph width ≈ 0.58 × font size for Excalidraw's "Normal"/Helvetica
 * family — close enough for layout purposes, never rendered directly).
 * **Real bug this fixes**: an unbound Excalidraw text element with no
 * `width`/`height` set is not reliably auto-measured when a scene is
 * loaded from raw JSON (unlike text created interactively through
 * Excalidraw's own UI, which measures via a live canvas context at
 * creation time) — found via a real rendered template where every
 * free text element (card bodies, footer hints) collapsed into an
 * unreadably tiny, wrapped sliver. Every text element this module
 * creates now carries an explicit, correct `width`/`height` so
 * Excalidraw never needs to guess.
 */
export function estimateTextSize(text: string, fontSize: number): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(text.length * fontSize * 0.58)),
    height: Math.round(fontSize * 1.25),
  };
}

function wrapTextToWidth(text: string, fontSize: number, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextSize(candidate, fontSize).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

/**
 * A multi-line, word-wrapped text element that fits within `maxWidth`
 * — used for any body/prompt text placed inside a card or quadrant,
 * where the natural single-line width would otherwise overflow the
 * container (a real bug found via a rendered SWOT template: a long
 * prompt question visibly overflowed past its quadrant's right edge).
 * Line breaks are inserted into `text` itself (real Excalidraw
 * multi-line text elements store their content pre-wrapped, computed
 * client-side when typed through the UI — a static scene loaded from
 * JSON has no equivalent live re-wrap step to rely on) so the element
 * renders correctly regardless of Excalidraw's own further layout.
 */
export function createWrappedText(
  id: string,
  x: number,
  y: number,
  text: string,
  typographyKey: keyof typeof TYPOGRAPHY,
  color: string,
  maxWidth: number,
  textAlign: "left" | "center" | "right" = "left",
): TemplateElementInput {
  const token = TYPOGRAPHY[typographyKey];
  const lines = wrapTextToWidth(text, token.fontSize, maxWidth);
  return tagTextIfKnownRole(
    {
      type: "text",
      id,
      x,
      y,
      text: lines.join("\n"),
      fontSize: token.fontSize,
      fontFamily: token.fontFamily,
      strokeColor: color,
      textAlign,
      width: maxWidth,
      height: Math.round(lines.length * token.fontSize * 1.25),
    },
    color,
    typographyKey,
  );
}

/** A plain, unbound text element using a named typography token. */
export function createText(
  id: string,
  x: number,
  y: number,
  text: string,
  typographyKey: keyof typeof TYPOGRAPHY,
  color: string,
  textAlign: "left" | "center" | "right" = "left",
): TemplateElementInput {
  const token = TYPOGRAPHY[typographyKey];
  const { width, height } = estimateTextSize(text, token.fontSize);
  return tagTextIfKnownRole(
    {
      type: "text",
      id,
      x,
      y,
      text,
      fontSize: token.fontSize,
      fontFamily: token.fontFamily,
      strokeColor: color,
      textAlign,
      width,
      height,
    },
    color,
    typographyKey,
  );
}

/**
 * A shape plus its bound label (real Excalidraw container/text
 * binding — see the module doc comment). Returns `[shape, text]`;
 * both must be pushed into the scene's element array, and the shape
 * must come first for a readable z-order.
 */
function boundLabel(
  shape: TemplateElementInput,
  textId: string,
  text: string,
  typographyKey: keyof typeof TYPOGRAPHY,
  color: string,
): [TemplateElementInput, TemplateElementInput] {
  const token = TYPOGRAPHY[typographyKey];
  shape.boundElements = [...(shape.boundElements ?? []), { id: textId, type: "text" }];
  const textElement: TemplateElementInput = tagTextIfKnownRole(
    {
      type: "text",
      id: textId,
      x: shape.x,
      y: shape.y,
      width: shape.width,
      height: shape.height,
      text,
      fontSize: token.fontSize,
      fontFamily: token.fontFamily,
      strokeColor: color,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: shape.id,
    },
    color,
    typographyKey,
  );
  return [shape, textElement];
}

/**
 * A page/section-level display title, optionally with a subtitle
 * underneath — the entry point most templates start with.
 */
export function createTitleBlock(
  id: string,
  x: number,
  y: number,
  title: string,
  subtitle?: string,
): TemplateElementInput[] {
  const elements: TemplateElementInput[] = [
    createText(`${id}-title`, x, y, title, "displayTitle", COLOR_FAMILIES.neutral.primaryText),
  ];
  if (subtitle) {
    elements.push(
      createText(
        `${id}-subtitle`,
        x,
        y + TYPOGRAPHY.displayTitle.fontSize + SPACING.titleSpacing / 2,
        subtitle,
        "body",
        COLOR_FAMILIES.neutral.secondaryText,
      ),
    );
  }
  return elements;
}

/** A short colored header bar with a bound, centered title — used atop columns/sections/swimlanes. */
export function createSectionHeader(
  id: string,
  x: number,
  y: number,
  width: number,
  title: string,
  colorFamily: ColorFamilyName = "indigo",
): TemplateElementInput[] {
  const height = 44;
  const shape = applyShapePreset({ type: "rectangle", id, x, y, width, height }, "columnHeader", colorFamily);
  return boundLabel(shape, `${id}-label`, title, "sectionTitle", COLOR_FAMILIES[colorFamily].primaryText);
}

/**
 * A card: a container shape with a bound title, and (optionally) a
 * separate body-text element underneath — Excalidraw only supports
 * one bound text per container, so a card with both a title and a
 * body uses a bound title plus a free (but card-positioned) body text.
 */
export function createCard(options: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  body?: string;
  colorFamily?: ColorFamilyName;
  preset?: ShapePresetKey;
  /** Defaults to "rectangle" — set to "ellipse" for a start/end node, or "diamond" for a decision-shaped card. */
  shapeType?: "rectangle" | "ellipse" | "diamond";
  /**
   * Defaults to "center" (a real bound, vertically-centered label —
   * right for a small card/badge-like shape) when there's no body
   * text, or "top-left" automatically once there is one. Pass
   * `"top-left"` explicitly for a large section/container shape whose
   * title should read like a header pinned to the corner rather than
   * floating in the middle of a mostly-empty box — a real bug found
   * via a rendered Software Architecture template, where a large
   * "trust boundary" container's centered title visually collided
   * with the service nodes placed inside it.
   */
  titlePosition?: "center" | "top-left";
}): TemplateElementInput[] {
  const {
    id,
    x,
    y,
    width,
    height,
    title,
    body,
    colorFamily = "blue",
    preset = "primaryCard",
    shapeType = "rectangle",
    titlePosition = body ? "top-left" : "center",
  } = options;
  const shape = applyShapePreset({ type: shapeType, id, x, y, width, height }, preset, colorFamily);
  const family = COLOR_FAMILIES[colorFamily];

  if (titlePosition === "center") {
    return boundLabel(shape, `${id}-label`, title, "cardTitle", family.primaryText);
  }

  const titleText: TemplateElementInput = createText(
    `${id}-title`,
    x + SPACING.innerPadding,
    y + SPACING.innerPadding,
    title,
    "cardTitle",
    family.primaryText,
  );
  if (!body) {
    return [shape, titleText];
  }
  const bodyText: TemplateElementInput = createWrappedText(
    `${id}-body`,
    x + SPACING.innerPadding,
    y + SPACING.innerPadding + TYPOGRAPHY.cardTitle.fontSize + SPACING.titleSpacing / 2,
    body,
    "body",
    family.secondaryText,
    width - 2 * SPACING.innerPadding,
  );
  return [shape, titleText, bodyText];
}

/** A single sticky note — a short bound label on a small square-ish card. */
export function createSticky(
  id: string,
  x: number,
  y: number,
  text: string,
  colorFamily: ColorFamilyName = "yellow",
  width = 200,
  height = 120,
): TemplateElementInput[] {
  const shape = applyShapePreset({ type: "rectangle", id, x, y, width, height }, "stickyNote", colorFamily);
  return boundLabel(shape, `${id}-label`, text, "body", COLOR_FAMILIES[colorFamily].primaryText);
}

/** A small pill badge (priority/status/owner indicator) — a labelPill shape with a bound short label. */
export function createBadge(
  id: string,
  x: number,
  y: number,
  text: string,
  colorFamily: ColorFamilyName = "gray",
): TemplateElementInput[] {
  const width = Math.max(56, text.length * 7 + 24);
  const height = 26;
  const shape = applyShapePreset({ type: "rectangle", id, x, y, width, height }, "labelPill", colorFamily);
  return boundLabel(shape, `${id}-label`, text, "badge", COLOR_FAMILIES[colorFamily].primaryText);
}

/** A full column: a section container, a header bar, and returns the usable content-area bounds for the caller to place cards into. */
export function createColumn(options: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  colorFamily?: ColorFamilyName;
}): { elements: TemplateElementInput[]; contentArea: { x: number; y: number; width: number; height: number } } {
  const { id, x, y, width, height, title, colorFamily = "neutral" } = options;
  const container = applyShapePreset({ type: "rectangle", id, x, y, width, height }, "sectionContainer", colorFamily);
  const header = createSectionHeader(`${id}-header`, x + SPACING.innerPadding / 2, y + SPACING.innerPadding / 2, width - SPACING.innerPadding, title, colorFamily);
  const headerHeight = 44;
  return {
    elements: [container, ...header],
    contentArea: {
      x: x + SPACING.innerPadding,
      y: y + SPACING.innerPadding + headerHeight + SPACING.titleSpacing,
      width: width - 2 * SPACING.innerPadding,
      height: height - 2 * SPACING.innerPadding - headerHeight - SPACING.titleSpacing,
    },
  };
}

/** A horizontal swimlane row: a left-hand label header plus a lane body, spanning `width`. */
export function createSwimlane(options: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  colorFamily?: ColorFamilyName;
}): { elements: TemplateElementInput[]; contentArea: { x: number; y: number; width: number; height: number } } {
  const { id, x, y, width, height, title, colorFamily = "neutral" } = options;
  const labelWidth = 160;
  const laneLabel = applyShapePreset(
    { type: "rectangle", id: `${id}-label-bg`, x, y, width: labelWidth, height },
    "columnHeader",
    colorFamily,
  );
  const [laneLabelShape, laneLabelText] = boundLabel(
    laneLabel,
    `${id}-label`,
    title,
    "sectionTitle",
    COLOR_FAMILIES[colorFamily].primaryText,
  );
  const lane = applyShapePreset(
    { type: "rectangle", id: `${id}-lane`, x: x + labelWidth + SPACING.cardGap, y, width: width - labelWidth - SPACING.cardGap, height },
    "secondaryCard",
    "neutral",
  );
  return {
    elements: [laneLabelShape, laneLabelText, lane],
    contentArea: {
      x: x + labelWidth + SPACING.cardGap + SPACING.innerPadding,
      y: y + SPACING.innerPadding,
      width: width - labelWidth - SPACING.cardGap - 2 * SPACING.innerPadding,
      height: height - 2 * SPACING.innerPadding,
    },
  };
}

/** A 2x2 matrix: four equally-sized quadrants with bound titles, plus optional axis labels. */
export function createMatrix(options: {
  id: string;
  x: number;
  y: number;
  size: number;
  quadrants: [
    { title: string; colorFamily: ColorFamilyName },
    { title: string; colorFamily: ColorFamilyName },
    { title: string; colorFamily: ColorFamilyName },
    { title: string; colorFamily: ColorFamilyName },
  ];
  xAxisLabel?: string;
  yAxisLabel?: string;
}): TemplateElementInput[] {
  const { id, x, y, size, quadrants, xAxisLabel, yAxisLabel } = options;
  const half = (size - SPACING.cardGap) / 2;
  const positions: [number, number][] = [
    [x, y],
    [x + half + SPACING.cardGap, y],
    [x, y + half + SPACING.cardGap],
    [x + half + SPACING.cardGap, y + half + SPACING.cardGap],
  ];
  const elements: TemplateElementInput[] = [];
  quadrants.forEach((q, i) => {
    const [qx, qy] = positions[i];
    const shape = applyShapePreset(
      { type: "rectangle", id: `${id}-quad-${i}`, x: qx, y: qy, width: half, height: half },
      "matrixQuadrant",
      q.colorFamily,
    );
    const [shapeEl, textEl] = boundLabel(shape, `${id}-quad-${i}-label`, q.title, "cardTitle", COLOR_FAMILIES[q.colorFamily].primaryText);
    elements.push(shapeEl, textEl);
  });
  if (xAxisLabel) {
    elements.push(createText(`${id}-x-axis`, x, y + size + SPACING.titleSpacing, xAxisLabel, "caption", COLOR_FAMILIES.neutral.secondaryText, "center"));
  }
  if (yAxisLabel) {
    elements.push(createText(`${id}-y-axis`, x - SPACING.sectionGap, y, yAxisLabel, "caption", COLOR_FAMILIES.neutral.secondaryText));
  }
  return elements;
}

/** A horizontal timeline: a connecting line plus evenly-spaced markers, each with a label and optional date caption. */
export function createTimeline(options: {
  id: string;
  x: number;
  y: number;
  width: number;
  milestones: { label: string; date?: string }[];
  colorFamily?: ColorFamilyName;
}): TemplateElementInput[] {
  const { id, x, y, width, milestones, colorFamily = "indigo" } = options;
  const preset = CONNECTOR_PRESETS.timelineConnector;
  const family = COLOR_FAMILIES[preset.colorFamily];
  const elements: TemplateElementInput[] = [
    {
      type: "arrow",
      id: `${id}-line`,
      x,
      y,
      points: [
        [0, 0],
        [width, 0],
      ],
      strokeColor: family.accent,
      strokeStyle: preset.strokeStyle,
      strokeWidth: preset.strokeWidth,
      endArrowhead: preset.endArrowhead,
    },
  ];
  const step = milestones.length > 1 ? width / (milestones.length - 1) : 0;
  milestones.forEach((milestone, i) => {
    const mx = x + step * i;
    const markerShape = applyShapePreset(
      { type: "ellipse", id: `${id}-marker-${i}`, x: mx - 12, y: y - 12, width: 24, height: 24 },
      "timelineMarker",
      colorFamily,
    );
    elements.push(markerShape);
    elements.push(
      createText(`${id}-label-${i}`, mx - 60, y + 20, milestone.label, "label", COLOR_FAMILIES.neutral.primaryText, "center"),
    );
    if (milestone.date) {
      elements.push(
        createText(`${id}-date-${i}`, mx - 60, y + 20 + TYPOGRAPHY.label.fontSize + 4, milestone.date, "caption", COLOR_FAMILIES.neutral.secondaryText, "center"),
      );
    }
  });
  return elements;
}

/** A persona card: a photo placeholder, name/role, and a stack of labeled trait cards positioned by the caller. */
export function createPersonaCard(options: {
  id: string;
  x: number;
  y: number;
  name: string;
  role: string;
  colorFamily?: ColorFamilyName;
}): TemplateElementInput[] {
  const { id, x, y, name, role, colorFamily = "purple" } = options;
  const family = COLOR_FAMILIES[colorFamily];
  const photo = applyShapePreset({ type: "ellipse", id: `${id}-photo`, x, y, width: 160, height: 160 }, "personaCard", colorFamily);
  return [
    photo,
    createText(`${id}-name`, x, y + 172, name, "sectionTitle", family.primaryText, "center"),
    createText(`${id}-role`, x, y + 172 + TYPOGRAPHY.sectionTitle.fontSize + 4, role, "caption", family.secondaryText, "center"),
  ];
}

/** A numbered process step: a small step-number badge plus a labeled process node, for flowcharts/roadmaps. */
export function createProcessStep(options: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  stepNumber: number;
  title: string;
  colorFamily?: ColorFamilyName;
}): TemplateElementInput[] {
  const { id, x, y, width, height, stepNumber, title, colorFamily = "blue" } = options;
  const family = COLOR_FAMILIES[colorFamily];
  const nodeShape = applyShapePreset({ type: "rectangle", id, x, y, width, height }, "processNode", colorFamily);
  const [shapeEl, textEl] = boundLabel(nodeShape, `${id}-label`, title, "cardTitle", family.primaryText);
  const badgeSize = 28;
  const badge = applyShapePreset(
    { type: "ellipse", id: `${id}-step`, x: x - badgeSize / 2, y: y - badgeSize / 2, width: badgeSize, height: badgeSize },
    "timelineMarker",
    colorFamily,
  );
  const [badgeEl, badgeTextEl] = boundLabel(badge, `${id}-step-label`, String(stepNumber), "stepNumber", "#ffffff");
  return [shapeEl, textEl, badgeEl, badgeTextEl];
}

/** A decision node (diamond) with a bound question label — flowcharts/decision trees. */
export function createDecisionNode(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  colorFamily: ColorFamilyName = "yellow",
): TemplateElementInput[] {
  const shape = applyShapePreset({ type: "diamond", id, x, y, width, height }, "decisionNode", colorFamily);
  return boundLabel(shape, `${id}-label`, text, "cardTitle", COLOR_FAMILIES[colorFamily].primaryText);
}

/**
 * A connector between two explicit points, using a named preset.
 * `label`, if given, is a small unbound caption placed at the
 * connector's midpoint (Excalidraw supports bound arrow labels, but a
 * midpoint caption is simpler and equally readable for the short
 * Yes/No-style labels these templates need).
 */
export function createConnector(
  id: string,
  from: readonly [number, number],
  to: readonly [number, number],
  presetKey: ConnectorPresetKey = "primaryArrow",
  label?: string,
): TemplateElementInput[] {
  const preset = CONNECTOR_PRESETS[presetKey];
  const family = COLOR_FAMILIES[preset.colorFamily];
  const [x, y] = from;
  const arrowBase: TemplateElementInput = {
    type: "arrow",
    id,
    x,
    y,
    points: [
      [0, 0],
      [to[0] - x, to[1] - y],
    ],
    strokeColor: family.accent,
    strokeStyle: preset.strokeStyle,
    strokeWidth: preset.strokeWidth,
    endArrowhead: preset.endArrowhead,
  };
  const arrowEl: TemplateElementInput = tagWithTemplateMetadata(arrowBase, {
    version: 1,
    role: "connector",
    originalColorFamily: preset.colorFamily,
    connectorPreset: presetKey,
  });
  if (!label) return [arrowEl];
  const midX = (from[0] + to[0]) / 2;
  const midY = (from[1] + to[1]) / 2;
  return [arrowEl, createText(`${id}-label`, midX - 20, midY - TYPOGRAPHY.caption.fontSize - 4, label, "caption", family.primaryText, "center")];
}

/**
 * Binds an already-built arrow to two already-built shapes by id,
 * mutating all three elements in place (the real Excalidraw
 * binding relationship — `boundElements` on each shape, `startBinding`/
 * `endBinding` on the arrow) so moving either shape in the live editor
 * keeps the connector attached. Call after all three elements are
 * already in the scene's element array.
 */
export function bindConnector(
  elements: TemplateElementInput[],
  arrowId: string,
  fromId: string,
  toId: string,
): void {
  const arrowEl = elements.find((e) => e.id === arrowId);
  const fromEl = elements.find((e) => e.id === fromId);
  const toEl = elements.find((e) => e.id === toId);
  if (!arrowEl || !fromEl || !toEl) {
    throw new Error(`bindConnector: could not find all of arrow=${arrowId} from=${fromId} to=${toId}`);
  }
  arrowEl.startBinding = { elementId: fromId, focus: 0, gap: 4 };
  arrowEl.endBinding = { elementId: toId, focus: 0, gap: 4 };
  fromEl.boundElements = [...(fromEl.boundElements ?? []), { id: arrowId, type: "arrow" }];
  toEl.boundElements = [...(toEl.boundElements ?? []), { id: arrowId, type: "arrow" }];
}

/** A small legend: a swatch + label row per entry, stacked vertically. */
export function createLegend(
  id: string,
  x: number,
  y: number,
  items: { colorFamily: ColorFamilyName; label: string }[],
): TemplateElementInput[] {
  const elements: TemplateElementInput[] = [];
  const rowHeight = 28;
  items.forEach((item, i) => {
    const rowY = y + i * rowHeight;
    const family = COLOR_FAMILIES[item.colorFamily];
    elements.push({
      type: "rectangle",
      id: `${id}-swatch-${i}`,
      x,
      y: rowY,
      width: 18,
      height: 18,
      backgroundColor: family.accent,
      strokeColor: family.border,
      roundness: toRoundness(4),
      strokeWidth: 1,
      fillStyle: "solid",
      roughness: 0,
    });
    elements.push(createText(`${id}-label-${i}`, x + 26, rowY - 2, item.label, "caption", COLOR_FAMILIES.neutral.secondaryText));
  });
  return elements;
}

/** A small italic-weight usage hint at the bottom of a template — "how to use this" guidance, not part of the template's own content. */
export function createFooterHint(id: string, x: number, y: number, text: string): TemplateElementInput {
  return createText(id, x, y, text, "caption", COLOR_FAMILIES.gray.secondaryText);
}

/** A real Excalidraw frame — a labeled, movable/resizable grouping boundary. Useful both for visual sectioning and as the basis for presentation-mode navigation (a later phase). */
export function createCanvasFrame(id: string, x: number, y: number, width: number, height: number, name: string): TemplateElementInput {
  return { type: "frame", id, x, y, width, height, name };
}

export interface ElementBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Repositions a list of same-height bounds into a single horizontal row with a consistent gap, preserving each item's original y/width/height. */
export function distributeHorizontally(items: ElementBounds[], startX: number, gap: number = SPACING.cardGap): ElementBounds[] {
  let cursor = startX;
  return items.map((item) => {
    const placed = { ...item, x: cursor };
    cursor += item.width + gap;
    return placed;
  });
}

/** Repositions a list of bounds into a single vertical stack with a consistent gap, preserving each item's original x/width/height. */
export function distributeVertically(items: ElementBounds[], startY: number, gap: number = SPACING.cardGap): ElementBounds[] {
  let cursor = startY;
  return items.map((item) => {
    const placed = { ...item, y: cursor };
    cursor += item.height + gap;
    return placed;
  });
}

/** Aligns every item's horizontal center to the first item's horizontal center, preserving each item's own y/width/height. */
export function alignCenters(items: ElementBounds[]): ElementBounds[] {
  if (items.length === 0) return items;
  const centerX = items[0].x + items[0].width / 2;
  return items.map((item) => ({ ...item, x: centerX - item.width / 2 }));
}

/** Computes evenly-spaced grid cell positions for `columns * rows` cells of a fixed size — the caller places content into each returned bound. */
export function createGridLayout(options: {
  originX: number;
  originY: number;
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  gap?: number;
}): ElementBounds[] {
  const { originX, originY, columns, rows, cellWidth, cellHeight, gap = SPACING.cardGap } = options;
  const cells: ElementBounds[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      cells.push({
        x: originX + col * (cellWidth + gap),
        y: originY + row * (cellHeight + gap),
        width: cellWidth,
        height: cellHeight,
      });
    }
  }
  return cells;
}
