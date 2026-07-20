/**
 * Applies a curated style preset to a whiteboard scene's
 * template-origin elements — the actual "customize this template"
 * operation, driven entirely by the real metadata `templateMetadata.ts`
 * tags onto every element the template framework builds. See
 * docs/WHITEBOARD_CUSTOMIZATION.md.
 *
 * **Only ever touches tagged (template-origin) elements.** Every
 * scope option ("selection"/"template"/"whole-scene") differs only in
 * *which subset* of tagged elements qualifies — never in whether an
 * untagged element (a raster image, an imported `.excalidraw` shape,
 * a hand-drawn user element) can be touched. This is what makes
 * "whole-scene" scope safe to offer at all: it means "every
 * template-origin element currently on this board," not literally
 * every element.
 *
 * **Only ever mutates style properties** — `backgroundColor`/
 * `strokeColor`/`roundness`/`strokeWidth`/`fillStyle`/`roughness`/
 * `fontSize`/`strokeStyle`. Never `x`/`y`/`width`/`height`/`points`/
 * `containerId`/`boundElements`/`startBinding`/`endBinding`/
 * `groupIds`/`id`. Positions, bindings, and group relationships are
 * therefore preserved automatically, by construction, not by a
 * separate "don't break bindings" check bolted on afterward.
 */

import { COLOR_FAMILIES, CONNECTOR_PRESETS, SHAPE_PRESETS, TYPOGRAPHY, type TypographyKey } from "./designTokens";
import { readTemplateMetadata } from "./templateMetadata";
import type { StylePreset } from "./customizationPresets";

export type CustomizationScope = "selection" | "template" | "whole-scene";

export interface CustomizableElement {
  id: string;
  type: string;
  customData?: Record<string, unknown>;
  backgroundColor?: string;
  strokeColor?: string;
  roundness?: { type: number; value?: number } | null;
  strokeWidth?: number;
  fillStyle?: "solid" | "hachure" | "cross-hatch";
  roughness?: number;
  fontSize?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  [key: string]: unknown;
}

const ADAPTIVE_RADIUS_TYPE = 3;

function toRoundness(value: number | null): { type: number; value?: number } | null {
  return value === null ? null : { type: ADAPTIVE_RADIUS_TYPE, value };
}

export interface ApplyCustomizationOptions {
  elements: CustomizableElement[];
  preset: StylePreset;
  scope: CustomizationScope;
  /** Required, and only consulted, when `scope === "selection"`. */
  selectedIds?: ReadonlySet<string>;
}

export interface ApplyCustomizationResult {
  /** A new array — every element is either the same reference (untouched) or a new object (restyled); never mutates the input. */
  elements: CustomizableElement[];
  viewBackgroundColor: string | null;
  changedCount: number;
}

function isInScope(element: CustomizableElement, scope: CustomizationScope, selectedIds: ReadonlySet<string> | undefined): boolean {
  if (scope === "selection") return selectedIds?.has(element.id) ?? false;
  // "template" and "whole-scene" both mean "every template-origin
  // element currently on the board" — see the module doc comment for
  // why that's safe. They're kept as distinct, clearly-labeled
  // options for the UI/API rather than collapsed into one, since a
  // future component library (a later phase) may want to distinguish
  // "just the original template" from "everything template-tagged."
  return true;
}

function restyleElement(element: CustomizableElement, preset: StylePreset): CustomizableElement {
  const meta = readTemplateMetadata(element);
  if (!meta) return element;

  if (meta.role === "shape") {
    const style = preset.renderShape(meta.originalColorFamily);
    return {
      ...element,
      backgroundColor: style.background,
      strokeColor: style.border,
      roundness: toRoundness(style.roundness),
      strokeWidth: style.strokeWidth,
      fillStyle: style.fillStyle,
      roughness: style.roughness,
    };
  }

  if (meta.role === "text") {
    const color = meta.colorRole ? preset.renderText(meta.originalColorFamily, meta.colorRole) : element.strokeColor;
    const typographyKey = meta.typographyKey as TypographyKey | undefined;
    const fontSize = typographyKey ? Math.round(TYPOGRAPHY[typographyKey].fontSize * preset.fontScale) : element.fontSize;
    return { ...element, strokeColor: color, fontSize };
  }

  // role === "connector"
  return {
    ...element,
    strokeColor: preset.renderConnectorColor(meta.originalColorFamily),
    strokeStyle: preset.connectorStrokeStyle,
    strokeWidth: preset.connectorStrokeWidth,
  };
}

/**
 * Returns a new elements array (and, for whole-scene scope, a new
 * canvas background) with every in-scope, template-tagged element
 * restyled per `preset` — a single pure transform, meant to be
 * applied to the live Excalidraw scene via exactly one
 * `updateScene`/history-committing call, so the whole operation is
 * one undo step (see `useWhiteboardCustomization.ts`).
 */
export function applyCustomization(options: ApplyCustomizationOptions): ApplyCustomizationResult {
  const { elements, preset, scope, selectedIds } = options;
  let changedCount = 0;
  const nextElements = elements.map((element) => {
    if (!isInScope(element, scope, selectedIds)) return element;
    const restyled = restyleElement(element, preset);
    if (restyled !== element) changedCount += 1;
    return restyled;
  });
  return {
    elements: nextElements,
    viewBackgroundColor: scope === "whole-scene" ? preset.canvasBackground : null,
    changedCount,
  };
}

function restoreOriginalStyle(element: CustomizableElement): CustomizableElement {
  const meta = readTemplateMetadata(element);
  if (!meta) return element;
  const family = COLOR_FAMILIES[meta.originalColorFamily];

  if (meta.role === "shape" && meta.shapePreset) {
    const shapePreset = SHAPE_PRESETS[meta.shapePreset];
    return {
      ...element,
      backgroundColor: family.background,
      strokeColor: family.border,
      roundness: toRoundness(shapePreset.roundness),
      strokeWidth: shapePreset.strokeWidth,
      fillStyle: shapePreset.fillStyle,
      roughness: shapePreset.roughness,
    };
  }

  if (meta.role === "text") {
    const typographyKey = meta.typographyKey as TypographyKey | undefined;
    return {
      ...element,
      strokeColor: meta.colorRole ? family[meta.colorRole] : element.strokeColor,
      fontSize: typographyKey ? TYPOGRAPHY[typographyKey].fontSize : element.fontSize,
    };
  }

  if (meta.role === "connector" && meta.connectorPreset) {
    const connectorPreset = CONNECTOR_PRESETS[meta.connectorPreset];
    return {
      ...element,
      strokeColor: family.accent,
      strokeStyle: connectorPreset.strokeStyle,
      strokeWidth: connectorPreset.strokeWidth,
    };
  }

  return element;
}

/**
 * "Reset template styling" — restores every in-scope, template-tagged
 * element back to the exact visual treatment its `customData` records
 * as original (the real values `templates.ts` authored it with, via
 * `designTokens.ts`'s own tables — not a generic default, and not
 * whatever the last-applied preset happened to produce). Content
 * (text), structure (bindings, groups, positions), images, and links
 * are all untouched, for the same structural reason `applyCustomization`
 * never touches them — this function only ever assigns the same small
 * set of style properties.
 */
export function resetTemplateStyling(
  elements: CustomizableElement[],
  scope: CustomizationScope,
  selectedIds?: ReadonlySet<string>,
): ApplyCustomizationResult {
  let changedCount = 0;
  const nextElements = elements.map((element) => {
    if (!isInScope(element, scope, selectedIds)) return element;
    const restored = restoreOriginalStyle(element);
    if (restored !== element) changedCount += 1;
    return restored;
  });
  return { elements: nextElements, viewBackgroundColor: scope === "whole-scene" ? "#ffffff" : null, changedCount };
}
