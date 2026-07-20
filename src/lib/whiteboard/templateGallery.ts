/**
 * Phase 9 — a unified `GalleryTemplate` shape covering both built-in
 * (`WHITEBOARD_TEMPLATES`, plain in-memory objects) and user templates
 * (`whiteboards` rows with `is_template = 1`), so the gallery UI, its
 * search, and its category filter operate on one consistent type
 * rather than branching on origin everywhere. See
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 */

import type { Whiteboard } from "../../domain/whiteboard";
import { TEMPLATE_CATEGORIES, WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "./templates";
import { computeTemplateComplexity, getTemplateGalleryMetadata, type TemplateComplexity } from "./templateMetadataCatalog";
import { scanSceneForPrivacyConcerns } from "./templatePrivacyScan";

export type GalleryTemplateOrigin = "built-in" | "user";

export interface GalleryTemplate {
  id: string;
  title: string;
  description: string;
  category: string;
  origin: GalleryTemplateOrigin;
  sceneJson: string;
  complexity: TemplateComplexity;
  bestFor: string | null;
  includedSections: readonly string[];
  keywords: readonly string[];
  /** Only ever set for a user template that already has one stored (`whiteboards.thumbnail_data_url`) — built-ins are always rendered client-side, and a user template without one yet also renders client-side as a one-time fallback. */
  storedThumbnailDataUrl: string | null;
  /** `null` for a built-in (privacy scanning is a *user*-template-authoring concern — see `templatePrivacyScan.ts`'s own doc comment for why: a built-in template is authored by NexaNote itself and never contains a real page link or a locally-stored image tied to any user's data). */
  privacy: { hasLocalImages: boolean; hasPageLinks: boolean } | null;
}

function safeParseElements(sceneJson: string): unknown[] {
  try {
    const parsed = JSON.parse(sceneJson) as { elements?: unknown };
    return Array.isArray(parsed.elements) ? parsed.elements : [];
  } catch {
    return [];
  }
}

export function builtInToGalleryTemplate(template: WhiteboardTemplate): GalleryTemplate {
  const meta = getTemplateGalleryMetadata(template.id);
  return {
    id: template.id,
    title: template.title,
    description: template.description,
    category: template.category,
    origin: "built-in",
    sceneJson: template.sceneJson,
    complexity: computeTemplateComplexity(safeParseElements(template.sceneJson) as never),
    bestFor: meta?.bestFor ?? null,
    includedSections: meta?.includedSections ?? [],
    keywords: meta?.keywords ?? [],
    storedThumbnailDataUrl: null,
    privacy: null,
  };
}

export function userTemplateToGalleryTemplate(whiteboard: Whiteboard): GalleryTemplate {
  const privacyResult = scanSceneForPrivacyConcerns(whiteboard.sceneJson);
  return {
    id: whiteboard.id,
    title: whiteboard.title,
    description: whiteboard.templateDescription ?? "",
    category: whiteboard.templateCategory ?? "Other",
    origin: "user",
    sceneJson: whiteboard.sceneJson,
    complexity: computeTemplateComplexity(safeParseElements(whiteboard.sceneJson) as never),
    bestFor: null,
    includedSections: [],
    keywords: [],
    storedThumbnailDataUrl: whiteboard.thumbnailDataUrl,
    privacy: { hasLocalImages: privacyResult.localImageCount > 0, hasPageLinks: privacyResult.pageLinkCount > 0 },
  };
}

export const GALLERY_CATEGORY_ALL = "All";

/** The exact category vocabulary in use — derived from the real, typed `TEMPLATE_CATEGORIES` constant (never a hardcoded, possibly-drifted duplicate list). */
export function galleryCategoryOptions(): readonly string[] {
  return [GALLERY_CATEGORY_ALL, ...TEMPLATE_CATEGORIES];
}

function turkishLower(value: string): string {
  return value.toLocaleLowerCase("tr");
}

function matchesQuery(template: GalleryTemplate, query: string): boolean {
  if (query.length === 0) return true;
  const haystacks = [
    template.title,
    template.description,
    template.category,
    template.bestFor ?? "",
    ...template.keywords,
    ...template.includedSections,
  ];
  return haystacks.some((text) => turkishLower(text).includes(query));
}

/**
 * Case-insensitive, Turkish-aware (`toLocaleLowerCase("tr")` — the
 * same locale-folding approach `findReplace.ts` already established
 * for the same İ/I/ı distinction), instant, in-memory, no network —
 * search over a fixed 20-built-in-plus-a-moderate-number-of-user-templates
 * list has no need for FTS5 or debouncing.
 */
export function searchGalleryTemplates(
  templates: readonly GalleryTemplate[],
  query: string,
  category: string = GALLERY_CATEGORY_ALL,
): GalleryTemplate[] {
  const normalizedQuery = turkishLower(query.trim());
  return templates.filter((template) => {
    const matchesCategory = category === GALLERY_CATEGORY_ALL || template.category === category;
    return matchesCategory && matchesQuery(template, normalizedQuery);
  });
}

export function allBuiltInGalleryTemplates(): GalleryTemplate[] {
  return WHITEBOARD_TEMPLATES.map(builtInToGalleryTemplate);
}
