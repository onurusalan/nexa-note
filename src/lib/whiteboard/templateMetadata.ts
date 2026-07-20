/**
 * Safe, versioned template-origin metadata for whiteboard elements —
 * the identification mechanism the customization panel (Phase 5) uses
 * to find "which elements did the template framework build, and what
 * was their original style" without relying on fragile heuristics
 * (color matching, text content, position). See
 * docs/WHITEBOARD_CUSTOMIZATION.md.
 *
 * Uses Excalidraw's own `customData?: Record<string, any>` element
 * field — part of Excalidraw's public element schema, specifically
 * intended for host applications to attach their own metadata.
 * Verified (by reading `restoreElement` in
 * `node_modules/@excalidraw/excalidraw`) that `customData` is
 * explicitly preserved through `restore()`, so it survives save/
 * reload, `serializeAsJSON`, PNG/SVG/`.excalidraw` export, and
 * `.excalidraw` re-import — no NexaNote-specific persistence needed
 * beyond what already exists. A whiteboard with no tagged elements
 * (any board created before this metadata existed, or a hand-drawn
 * board with no template origin) simply has no elements
 * `isTemplateElement` recognizes — it opens and behaves exactly as it
 * always did; customization scoped to "template elements" just finds
 * nothing to restyle on such a board, never an error.
 */

import type { ColorFamilyName, ConnectorPresetKey, ShapePresetKey, TypographyKey } from "./designTokens";

/** Bumped only if the shape of `TemplateElementMetadata` changes incompatibly — `readTemplateMetadata` rejects anything else, rather than guessing. */
export const TEMPLATE_METADATA_VERSION = 1;

export type TemplateElementRole = "shape" | "text" | "connector";

export interface TemplateElementMetadata {
  version: 1;
  role: TemplateElementRole;
  /** The color family the template author actually chose for this element — what "Reset template styling" restores, not just a preset's generic default. */
  originalColorFamily: ColorFamilyName;
  shapePreset?: ShapePresetKey;
  connectorPreset?: ConnectorPresetKey;
  typographyKey?: TypographyKey;
  colorRole?: "primaryText" | "secondaryText";
}

export interface ExcalidrawLikeElement {
  id?: unknown;
  customData?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Mutates `element.customData.nexanote` in place and returns the same element, for easy chaining at the end of a builder function. */
export function tagWithTemplateMetadata<T extends { customData?: Record<string, unknown> }>(
  element: T,
  metadata: TemplateElementMetadata,
): T {
  element.customData = { ...(element.customData ?? {}), nexanote: metadata };
  return element;
}

function isColorFamilyName(value: unknown): value is ColorFamilyName {
  return (
    typeof value === "string" &&
    ["neutral", "gray", "blue", "indigo", "purple", "green", "teal", "orange", "red", "yellow"].includes(value)
  );
}

/** Validates and returns an element's template metadata, or `null` if absent, malformed, or from an incompatible future version — never throws on untrusted/older data. */
export function readTemplateMetadata(element: { customData?: Record<string, unknown> }): TemplateElementMetadata | null {
  const raw = element.customData?.nexanote;
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<TemplateElementMetadata>;
  if (data.version !== TEMPLATE_METADATA_VERSION) return null;
  if (data.role !== "shape" && data.role !== "text" && data.role !== "connector") return null;
  if (!isColorFamilyName(data.originalColorFamily)) return null;
  return {
    version: TEMPLATE_METADATA_VERSION,
    role: data.role,
    originalColorFamily: data.originalColorFamily,
    shapePreset: data.shapePreset,
    connectorPreset: data.connectorPreset,
    typographyKey: data.typographyKey,
    colorRole: data.colorRole,
  };
}

export function isTemplateElement(element: { customData?: Record<string, unknown> }): boolean {
  return readTemplateMetadata(element) !== null;
}
