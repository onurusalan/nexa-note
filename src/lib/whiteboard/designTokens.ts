/**
 * Whiteboard design-token system — typography scale, spacing rhythm,
 * shape/connector presets, and a curated color-family palette every
 * built-in template (and the customization panel, once it exists)
 * draws from, instead of each template hand-picking ad hoc font
 * sizes/colors/spacing. See docs/WHITEBOARD_DESIGN_SYSTEM.md and the
 * findings in docs/WHITEBOARD_QUALITY_AUDIT.md this directly
 * addresses (Findings 2, 4, 6).
 *
 * **Dark theme**: Excalidraw's own dark mode does not restyle
 * individual elements — `WhiteboardCanvas` just passes `theme` through
 * to `<Excalidraw theme={...}>`, which applies a CSS filter
 * (brightness-invert + hue-rotate) to the whole canvas. Every color
 * below only needs to be chosen for good contrast in *light* mode;
 * Excalidraw's existing, already-tested filter handles the dark-mode
 * shift automatically (verified by this app's own existing dark-theme
 * Playwright coverage in `e2e/whiteboards.spec.ts`) — there is no
 * second "dark" hex value to author or keep in sync.
 *
 * **No new dependency**: the color values are hand-written, not
 * imported from a palette library — they follow the well-known,
 * MIT-licensed Open Color scale's shade values (the same palette the
 * pre-existing template colors like `#a5d8ff`/`#b2f2bb`/`#ffc9c9`
 * already happened to be drawn from), formalized here into named
 * families with guaranteed background/border/text/accent roles
 * instead of scattered raw hex literals.
 */

// Excalidraw's own FONT_FAMILY constant values (stable, part of its
// public schema — not otherwise documented in this codebase since no
// template set `fontFamily` before this token system existed, always
// falling back to Excalidraw's own default of 1/Virgil).
export const FONT_FAMILY_HAND_DRAWN = 1;
export const FONT_FAMILY_NORMAL = 2;
export const FONT_FAMILY_CODE = 3;

export interface TypographyToken {
  fontSize: number;
  fontFamily: number;
}

/**
 * Named typographic scale. `fontFamily` defaults to
 * `FONT_FAMILY_NORMAL` (Helvetica-like) rather than Excalidraw's own
 * hand-drawn default — a deliberate choice for a cleaner,
 * presentation-ready look; `stepNumber`/`badge` intentionally keep a
 * slightly rounder, friendlier feel by staying on the normal family
 * too (Excalidraw has no bold/weight axis on text elements, so
 * hierarchy here is expressed through size and, at the shape layer,
 * background/accent color — never font-weight, which doesn't exist).
 */
export const TYPOGRAPHY = {
  displayTitle: { fontSize: 32, fontFamily: FONT_FAMILY_NORMAL },
  sectionTitle: { fontSize: 20, fontFamily: FONT_FAMILY_NORMAL },
  cardTitle: { fontSize: 16, fontFamily: FONT_FAMILY_NORMAL },
  body: { fontSize: 14, fontFamily: FONT_FAMILY_NORMAL },
  caption: { fontSize: 12, fontFamily: FONT_FAMILY_NORMAL },
  label: { fontSize: 13, fontFamily: FONT_FAMILY_NORMAL },
  badge: { fontSize: 11, fontFamily: FONT_FAMILY_NORMAL },
  stepNumber: { fontSize: 15, fontFamily: FONT_FAMILY_NORMAL },
} as const satisfies Record<string, TypographyToken>;
export type TypographyKey = keyof typeof TYPOGRAPHY;

/**
 * Named spacing rhythm, in canvas units (Excalidraw's own coordinate
 * space — roughly CSS pixels at 100% zoom). Every template built on
 * this system should reach for one of these rather than an
 * inline magic number.
 */
export const SPACING = {
  /** Gap between two major sections/columns (e.g. Kanban lanes, roadmap quarters). */
  sectionGap: 40,
  /** Gap between two cards within the same section. */
  cardGap: 16,
  /** Padding inside a card/container between its border and its content. */
  innerPadding: 16,
  /** Vertical gap between a title and the content below it. */
  titleSpacing: 12,
  /** Minimum clearance a connector's routing should keep from unrelated shapes. */
  connectorSpacing: 24,
  /** Gap between unrelated element groups (e.g. a legend and the diagram it describes). */
  groupGap: 32,
  /** Minimum margin every template keeps from the canvas origin, so nothing starts flush at (0,0). */
  canvasMargin: 60,
} as const;
export type SpacingKey = keyof typeof SPACING;

export interface ColorFamily {
  /** Fill for cards/containers in this family. */
  background: string;
  /** Stroke for cards/containers in this family. */
  border: string;
  /** Primary text color, guaranteed-readable against `background`. */
  primaryText: string;
  /** Secondary/caption text — still readable, deliberately a step softer than `primaryText`. */
  secondaryText: string;
  /** A vivid, saturated color for badges/highlights/connectors in this family. */
  accent: string;
  /** A soft, low-emphasis variant of `accent` for subtle badges or muted connectors. */
  mutedAccent: string;
}

export const COLOR_FAMILY_NAMES = [
  "neutral",
  "gray",
  "blue",
  "indigo",
  "purple",
  "green",
  "teal",
  "orange",
  "red",
  "yellow",
] as const;
export type ColorFamilyName = (typeof COLOR_FAMILY_NAMES)[number];

export const COLOR_FAMILIES: Record<ColorFamilyName, ColorFamily> = {
  neutral: {
    background: "#f8f9fa",
    border: "#dee2e6",
    primaryText: "#212529",
    secondaryText: "#495057",
    accent: "#495057",
    mutedAccent: "#e9ecef",
  },
  gray: {
    background: "#e9ecef",
    border: "#ced4da",
    primaryText: "#212529",
    secondaryText: "#495057",
    accent: "#868e96",
    mutedAccent: "#dee2e6",
  },
  blue: {
    background: "#e7f5ff",
    border: "#74c0fc",
    primaryText: "#1864ab",
    secondaryText: "#1971c2",
    accent: "#339af0",
    mutedAccent: "#a5d8ff",
  },
  indigo: {
    background: "#edf2ff",
    border: "#91a7ff",
    primaryText: "#364fc7",
    secondaryText: "#3b5bdb",
    accent: "#5c7cfa",
    mutedAccent: "#bac8ff",
  },
  purple: {
    background: "#f3f0ff",
    border: "#b197fc",
    primaryText: "#5f3dc4",
    secondaryText: "#6741d9",
    accent: "#845ef7",
    mutedAccent: "#d0bfff",
  },
  green: {
    background: "#ebfbee",
    border: "#8ce99a",
    primaryText: "#1b5e26",
    secondaryText: "#237032",
    accent: "#51cf66",
    mutedAccent: "#b2f2bb",
  },
  teal: {
    background: "#e6fcf5",
    border: "#63e6be",
    primaryText: "#087f5b",
    secondaryText: "#099268",
    accent: "#20c997",
    mutedAccent: "#96f2d7",
  },
  orange: {
    background: "#fff4e6",
    border: "#ffc078",
    primaryText: "#993d00",
    secondaryText: "#c23616",
    accent: "#ff922b",
    mutedAccent: "#ffd8a8",
  },
  red: {
    background: "#fff5f5",
    border: "#ffa8a8",
    primaryText: "#c92a2a",
    secondaryText: "#e03131",
    accent: "#fa5252",
    mutedAccent: "#ffc9c9",
  },
  yellow: {
    background: "#fff9db",
    border: "#ffe066",
    primaryText: "#7a4a00",
    secondaryText: "#946200",
    accent: "#fab005",
    mutedAccent: "#ffec99",
  },
};

/**
 * A shape's visual treatment — consumed by the builder functions in
 * `templateComponents.ts`, never applied to raw Excalidraw properties
 * directly by a template. `roundness` mirrors Excalidraw's own
 * `roundness` element property shape (`null` for sharp corners, a
 * `{type: 3, value}` adaptive-radius object otherwise — type `3` is
 * Excalidraw's "adaptive radius" roundness algorithm, the same one
 * its own UI defaults to for rounded rectangles).
 */
export interface ShapePreset {
  colorFamily: ColorFamilyName;
  roundness: number | null;
  strokeWidth: number;
  fillStyle: "solid" | "hachure" | "cross-hatch";
  roughness: number;
}

export const SHAPE_PRESETS = {
  primaryCard: { colorFamily: "blue", roundness: 12, strokeWidth: 2, fillStyle: "solid", roughness: 0 },
  secondaryCard: { colorFamily: "neutral", roundness: 10, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  stickyNote: { colorFamily: "yellow", roundness: 4, strokeWidth: 1, fillStyle: "solid", roughness: 1 },
  labelPill: { colorFamily: "gray", roundness: 999, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  sectionContainer: { colorFamily: "neutral", roundness: 16, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  decisionNode: { colorFamily: "yellow", roundness: null, strokeWidth: 2, fillStyle: "solid", roughness: 0 },
  processNode: { colorFamily: "blue", roundness: 8, strokeWidth: 2, fillStyle: "solid", roughness: 0 },
  startEndNode: { colorFamily: "green", roundness: 999, strokeWidth: 2, fillStyle: "solid", roughness: 0 },
  timelineMarker: { colorFamily: "indigo", roundness: 999, strokeWidth: 2, fillStyle: "solid", roughness: 0 },
  personaCard: { colorFamily: "purple", roundness: 12, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  matrixQuadrant: { colorFamily: "blue", roundness: 8, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  columnHeader: { colorFamily: "indigo", roundness: 8, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
  callout: { colorFamily: "orange", roundness: 10, strokeWidth: 1, fillStyle: "solid", roughness: 0 },
} as const satisfies Record<string, ShapePreset>;
export type ShapePresetKey = keyof typeof SHAPE_PRESETS;

/**
 * A connector's visual treatment — mirrors Excalidraw arrow element
 * properties (`strokeStyle`/`strokeWidth`/arrowheads).
 */
export interface ConnectorPreset {
  colorFamily: ColorFamilyName;
  strokeStyle: "solid" | "dashed" | "dotted";
  strokeWidth: number;
  endArrowhead: "arrow" | "triangle" | "dot" | null;
  /** Excalidraw's own `roundness` field, reused as-is (not a NexaNote invention) — `2` is `ROUNDNESS.PROPORTIONAL_RADIUS`, the same value Excalidraw's own "curved" line/arrow edge style uses. `undefined`/omitted means a straight connector. */
  roundness?: 2;
  /** Excalidraw's own `ExcalidrawArrowElement.elbowed` field — a right-angled, orthogonally-routed arrow. Omitted/false for every non-orthogonal preset. */
  elbowed?: boolean;
}

export const CONNECTOR_PRESETS = {
  primaryArrow: { colorFamily: "gray", strokeStyle: "solid", strokeWidth: 2, endArrowhead: "arrow" },
  secondaryArrow: { colorFamily: "gray", strokeStyle: "solid", strokeWidth: 1, endArrowhead: "arrow" },
  dashedDependency: { colorFamily: "gray", strokeStyle: "dashed", strokeWidth: 1, endArrowhead: "arrow" },
  decisionBranch: { colorFamily: "indigo", strokeStyle: "solid", strokeWidth: 2, endArrowhead: "triangle" },
  timelineConnector: { colorFamily: "gray", strokeStyle: "solid", strokeWidth: 2, endArrowhead: null },
  associationLine: { colorFamily: "gray", strokeStyle: "dotted", strokeWidth: 1, endArrowhead: null },
  softCurved: { colorFamily: "blue", strokeStyle: "solid", strokeWidth: 2, endArrowhead: "arrow", roundness: 2 },
  orthogonal: { colorFamily: "gray", strokeStyle: "solid", strokeWidth: 2, endArrowhead: "arrow", elbowed: true },
  emphasis: { colorFamily: "red", strokeStyle: "solid", strokeWidth: 4, endArrowhead: "triangle" },
} as const satisfies Record<string, ConnectorPreset>;
export type ConnectorPresetKey = keyof typeof CONNECTOR_PRESETS;

/**
 * The 7 named presets the live connector-editing panel offers
 * (`WhiteboardConnectorPanel.tsx`), mapped to real `CONNECTOR_PRESETS`
 * keys — a display-name layer, not a second preset system. "Standard"
 * and "Association" reuse the same presets template authoring already
 * uses (`primaryArrow`/`associationLine`) under the user-facing names
 * the directive asks for.
 */
export const CONNECTOR_UI_PRESETS: readonly { id: ConnectorPresetKey; label: string; description: string }[] = [
  { id: "primaryArrow", label: "Standard", description: "A solid arrow — the default connector." },
  { id: "softCurved", label: "Soft Curved", description: "A gently curved arrow." },
  { id: "orthogonal", label: "Orthogonal", description: "A right-angled, elbow-routed arrow." },
  { id: "dashedDependency", label: "Dashed Dependency", description: "A dashed line for a loose dependency." },
  { id: "emphasis", label: "Emphasis", description: "A bold, thick arrow to highlight a key relationship." },
  { id: "decisionBranch", label: "Decision Branch", description: "A solid arrow with a triangle head, for Yes/No branches." },
  { id: "associationLine", label: "Association", description: "A dotted line with no arrowhead, for a loose association." },
];
