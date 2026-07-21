/**
 * Phase 13 — canonical scene integrity validation. Reuses every
 * structural check in `templateValidation.ts` (duplicate ids, invalid
 * bindings, orphan connectors, label/container consistency, empty
 * labels, dimensions, bounds, overlap) against `ValidatableElement`'s
 * generic bound — a real `ExcalidrawElement` satisfies it structurally
 * with no cast — and adds the checks that only make sense against a
 * *canonical* scene (one that actually has `version`/`versionNonce`/
 * `angle`/`frameId`/`groupIds`/`link`, none of which
 * `TemplateElementInput` carries): non-finite geometry/version,
 * invalid frame references, and unsafe/malformed link values. One
 * validator, reused rather than duplicated — see
 * docs/WHITEBOARD_RELEASE_READINESS.md "Scene integrity".
 */

import {
  validateScene,
  type SceneBoundsLimit,
  type SceneValidationResult,
  type ValidatableElement,
} from "./templateValidation";
import { parsePageLink } from "./pageLink";

export interface CanonicalSceneElement extends ValidatableElement {
  angle?: number;
  version?: number;
  versionNonce?: number;
  frameId?: string | null;
  groupIds?: readonly string[] | null;
  link?: string | null;
}

/** `x`/`y`/`width`/`height`/`angle`/`version`/`versionNonce` must all be real, finite numbers when present — `NaN`/`Infinity` are the concrete symptom of a corrupted or mis-restored element (never a legitimate Excalidraw value). */
export function findNonFiniteGeometry<T extends CanonicalSceneElement>(elements: readonly T[]): string[] {
  const problems: string[] = [];
  for (const el of elements) {
    const fields: [string, unknown][] = [
      ["x", el.x],
      ["y", el.y],
      ["width", el.width],
      ["height", el.height],
      ["angle", el.angle],
      ["version", el.version],
      ["versionNonce", el.versionNonce],
    ];
    for (const [name, value] of fields) {
      if (value === undefined || value === null) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        problems.push(`${el.id}: ${name} is not a finite number (${String(value)})`);
      }
    }
  }
  return problems;
}

/** A non-null `frameId` must reference a real, live element whose own `type === "frame"` — a stale/invalid frame reference would silently orphan the element from presentation-mode frame detection (`presentationPlan.ts`) and from Excalidraw's own frame-membership rendering. */
export function findInvalidFrameReferences<T extends CanonicalSceneElement>(elements: readonly T[]): string[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const problems: string[] = [];
  for (const el of elements) {
    if (!el.frameId || el.isDeleted) continue;
    const frame = byId.get(el.frameId);
    if (!frame || frame.isDeleted) {
      problems.push(`${el.id}: frameId "${el.frameId}" does not exist`);
    } else if (frame.type !== "frame") {
      problems.push(`${el.id}: frameId "${el.frameId}" refers to a "${frame.type}", not a frame`);
    }
  }
  return problems;
}

/**
 * Two link-safety concerns, both real regression classes this
 * session's export/presentation work already found and fixed once:
 * a `link` that starts with the internal scheme but fails to parse
 * (a malformed page-link, e.g. missing/invalid UUID — `parsePageLink`
 * is the same real parser the canvas click-handler and export both
 * already use, not a second regex), and a `link` that embeds an
 * internal asset URL or an absolute filesystem path directly in scene
 * data — local images are meant to travel via Excalidraw's own
 * `fileId`/`BinaryFiles`, never as a raw URL baked into an element.
 */
export function findUnsafeLinks<T extends CanonicalSceneElement>(elements: readonly T[]): string[] {
  const problems: string[] = [];
  for (const el of elements) {
    const link = el.link;
    if (!link) continue;
    if (link.startsWith("nexanote:") && !parsePageLink(link)) {
      problems.push(`${el.id}: link "${link}" looks like an internal page link but doesn't parse`);
    }
    if (/^asset:|asset\.localhost|^file:\/\/|^\/Users\/|^[A-Za-z]:\\/.test(link)) {
      problems.push(`${el.id}: link "${link}" embeds an internal asset URL or absolute filesystem path`);
    }
  }
  return problems;
}

export interface CanonicalSceneValidationResult extends SceneValidationResult {
  nonFiniteGeometry: string[];
  invalidFrameReferences: string[];
  unsafeLinks: string[];
}

/** The single entry point for validating a real canonical scene (a live export, a revision-restored scene, a user-template clone, an imported file) — every structural check `validateScene` runs, plus the canonical-only checks above. */
export function validateCanonicalScene<T extends CanonicalSceneElement>(
  elements: readonly T[],
  bounds?: SceneBoundsLimit,
): CanonicalSceneValidationResult {
  const structural = validateScene(elements, bounds);
  const nonFiniteGeometry = findNonFiniteGeometry(elements);
  const invalidFrameReferences = findInvalidFrameReferences(elements);
  const unsafeLinks = findUnsafeLinks(elements);
  return {
    ...structural,
    valid: structural.valid && nonFiniteGeometry.length === 0 && invalidFrameReferences.length === 0 && unsafeLinks.length === 0,
    nonFiniteGeometry,
    invalidFrameReferences,
    unsafeLinks,
  };
}
