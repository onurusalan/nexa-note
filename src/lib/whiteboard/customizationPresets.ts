/**
 * Curated whiteboard style presets — Phase 5 of the whiteboard
 * quality overhaul. Each preset is a coherent, intentionally-designed
 * combination of color treatment, corner/stroke style, font scale,
 * connector treatment, and canvas background — never a random color
 * substitution. See docs/WHITEBOARD_CUSTOMIZATION.md.
 *
 * A preset never invents new colors out of thin air: every visual
 * decision is still expressed in terms of the same `COLOR_FAMILIES`
 * every template already uses, just recombined (or, for "Dark
 * Presentation"/"High Contrast", re-mapped to a different role) —
 * consistent with `designTokens.ts`'s own "curated, theme-safe
 * families, never excessive random colors" rule.
 */

import { COLOR_FAMILIES, type ColorFamilyName } from "./designTokens";

export interface RenderedShapeStyle {
  background: string;
  border: string;
  roundness: number | null;
  strokeWidth: number;
  fillStyle: "solid" | "hachure" | "cross-hatch";
  roughness: number;
}

export interface StylePreset {
  id: string;
  name: string;
  description: string;
  /** The page/canvas background this preset uses (Excalidraw's `appState.viewBackgroundColor`). */
  canvasBackground: string;
  /** Multiplies every typography token's font size. */
  fontScale: number;
  connectorStrokeStyle: "solid" | "dashed" | "dotted";
  connectorStrokeWidth: number;
  renderShape(originalFamily: ColorFamilyName): RenderedShapeStyle;
  renderText(originalFamily: ColorFamilyName, colorRole: "primaryText" | "secondaryText"): string;
  renderConnectorColor(originalFamily: ColorFamilyName): string;
}

function identityFamily(name: ColorFamilyName): ColorFamilyName {
  return name;
}

/** "Modern" nudges every family toward a cooler, punchier neighbor rather than keeping the full original spread — a deliberate, curated remap, not an identity passthrough. */
const MODERN_FAMILY_MAP: Record<ColorFamilyName, ColorFamilyName> = {
  neutral: "indigo",
  gray: "indigo",
  blue: "indigo",
  indigo: "indigo",
  purple: "purple",
  green: "teal",
  teal: "teal",
  orange: "orange",
  red: "orange",
  yellow: "orange",
};

function standardShape(family: ColorFamilyName, roundness: number | null, strokeWidth: number, roughness = 0): RenderedShapeStyle {
  const c = COLOR_FAMILIES[family];
  return { background: c.background, border: c.border, roundness, strokeWidth, fillStyle: "solid", roughness };
}

export const STYLE_PRESETS: readonly StylePreset[] = [
  {
    id: "minimal",
    name: "Minimal",
    description: "Muted, near-monochrome — content over color.",
    canvasBackground: "#ffffff",
    fontScale: 0.95,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 1,
    renderShape: () => standardShape("gray", 6, 1),
    renderText: (_family, role) => COLOR_FAMILIES.gray[role],
    renderConnectorColor: () => COLOR_FAMILIES.gray.accent,
  },
  {
    id: "professional",
    name: "Professional",
    description: "The default NexaNote look — balanced color, moderate rounding.",
    canvasBackground: "#ffffff",
    fontScale: 1.0,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 2,
    renderShape: (family) => standardShape(identityFamily(family), 10, 1),
    renderText: (family, role) => COLOR_FAMILIES[family][role],
    renderConnectorColor: (family) => COLOR_FAMILIES[family].accent,
  },
  {
    id: "modern",
    name: "Modern",
    description: "Bolder, cooler palette with pronounced rounded corners.",
    canvasBackground: "#ffffff",
    fontScale: 1.05,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 2,
    renderShape: (family) => standardShape(MODERN_FAMILY_MAP[family], 20, 2),
    renderText: (family, role) => COLOR_FAMILIES[MODERN_FAMILY_MAP[family]][role],
    renderConnectorColor: (family) => COLOR_FAMILIES[MODERN_FAMILY_MAP[family]].accent,
  },
  {
    id: "colorful",
    name: "Colorful",
    description: "Keeps every template's full color variety, with confident rounded cards.",
    canvasBackground: "#ffffff",
    fontScale: 1.0,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 2,
    renderShape: (family) => standardShape(identityFamily(family), 14, 2),
    renderText: (family, role) => COLOR_FAMILIES[family][role],
    renderConnectorColor: (family) => COLOR_FAMILIES[family].accent,
  },
  {
    id: "soft-pastel",
    name: "Soft Pastel",
    description: "Gentle, low-contrast pastel cards on an off-white canvas.",
    canvasBackground: "#faf9ff",
    fontScale: 0.95,
    connectorStrokeStyle: "dotted",
    connectorStrokeWidth: 1,
    renderShape: (family) => standardShape(identityFamily(family), 20, 1),
    renderText: (family, role) => COLOR_FAMILIES[family][role],
    renderConnectorColor: (family) => COLOR_FAMILIES[family].mutedAccent,
  },
  {
    id: "dark-presentation",
    name: "Dark Presentation",
    description: "Saturated cards with light text on a dark canvas — built for projecting.",
    canvasBackground: "#16161f",
    fontScale: 1.05,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 2,
    renderShape: (family) => {
      const c = COLOR_FAMILIES[family];
      // Inverted roles: the family's own `primaryText` (already the
      // darkest, most saturated tone in the family — guaranteed >= 4:1
      // against white by the same contrast test `designTokens.test.ts`
      // already runs) becomes the card fill; the border picks up the
      // family's accent for a visible edge against the dark canvas.
      return { background: c.primaryText, border: c.accent, roundness: 12, strokeWidth: 1, fillStyle: "solid", roughness: 0 };
    },
    renderText: () => "#ffffff",
    renderConnectorColor: (family) => COLOR_FAMILIES[family].mutedAccent,
  },
  {
    id: "high-contrast",
    name: "High Contrast",
    description: "Pure black on white, thick strokes, sharp corners — maximum readability.",
    canvasBackground: "#ffffff",
    fontScale: 1.1,
    connectorStrokeStyle: "solid",
    connectorStrokeWidth: 3,
    renderShape: () => ({ background: "#ffffff", border: "#000000", roundness: null, strokeWidth: 3, fillStyle: "solid", roughness: 0 }),
    renderText: () => "#000000",
    renderConnectorColor: () => "#000000",
  },
];

export type StylePresetId = (typeof STYLE_PRESETS)[number]["id"];

export function getStylePreset(id: string): StylePreset | undefined {
  return STYLE_PRESETS.find((p) => p.id === id);
}
