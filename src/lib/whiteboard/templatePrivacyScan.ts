import { parsePageLink } from "./pageLink";

/**
 * Scans a whiteboard's `scene_json` for content that shouldn't silently
 * travel into a reusable template: internal page links (an element's
 * `.link` pointing at `nexanote://page/<uuid>` — a real page id on
 * *this* database that means nothing, or worse, means something
 * unrelated, once the template is duplicated/exported/shared) and local
 * images (`type: "image"` elements referencing a `fileId` only this
 * whiteboard's `whiteboard_files` rows resolve to a real file on disk —
 * see docs/USER_WHITEBOARD_TEMPLATES.md "Privacy"). Used before
 * "Save as template" and before "Import template" so the user can
 * choose to keep or strip each concern rather than have it happen
 * silently either way.
 */

interface SceneElementLike {
  link?: unknown;
  type?: unknown;
  fileId?: unknown;
  isDeleted?: unknown;
}

interface ParsedScene {
  elements: SceneElementLike[];
}

function parseScene(sceneJson: string): ParsedScene | null {
  try {
    const parsed = JSON.parse(sceneJson) as { elements?: unknown };
    if (!Array.isArray(parsed.elements)) return null;
    return { elements: parsed.elements as SceneElementLike[] };
  } catch {
    return null;
  }
}

export interface TemplatePrivacyScanResult {
  pageLinkCount: number;
  localImageCount: number;
}

export function scanSceneForPrivacyConcerns(sceneJson: string): TemplatePrivacyScanResult {
  const scene = parseScene(sceneJson);
  if (!scene) return { pageLinkCount: 0, localImageCount: 0 };

  let pageLinkCount = 0;
  let localImageCount = 0;
  for (const element of scene.elements) {
    if (element.isDeleted) continue;
    if (typeof element.link === "string" && parsePageLink(element.link)) {
      pageLinkCount += 1;
    }
    if (element.type === "image" && typeof element.fileId === "string") {
      localImageCount += 1;
    }
  }
  return { pageLinkCount, localImageCount };
}

/** Removes every element's page-link `.link` (leaving other links, if any, and the element itself untouched). Returns the scene unchanged (same string) if nothing needed stripping. */
export function stripPageLinks(sceneJson: string): string {
  const scene = parseScene(sceneJson);
  if (!scene) return sceneJson;
  const parsed = JSON.parse(sceneJson) as { elements: SceneElementLike[] };
  let changed = false;
  parsed.elements = parsed.elements.map((element) => {
    if (typeof element.link === "string" && parsePageLink(element.link)) {
      changed = true;
      return { ...element, link: null };
    }
    return element;
  });
  return changed ? JSON.stringify(parsed) : sceneJson;
}

/**
 * Removes `type: "image"` elements entirely — without a copied
 * `whiteboard_files` row for the new template, they'd render as
 * permanently-broken images rather than a real picture, so dropping the
 * element is more honest than leaving a dangling reference.
 */
export function stripLocalImages(sceneJson: string): string {
  const scene = parseScene(sceneJson);
  if (!scene) return sceneJson;
  const parsed = JSON.parse(sceneJson) as { elements: SceneElementLike[] };
  const before = parsed.elements.length;
  parsed.elements = parsed.elements.filter((element) => element.type !== "image");
  return parsed.elements.length === before ? sceneJson : JSON.stringify(parsed);
}
