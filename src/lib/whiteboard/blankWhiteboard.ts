/**
 * Phase 10 — the "is this whiteboard genuinely blank" predicate that
 * gates the onboarding starter surface. A whiteboard is blank when it
 * has no meaningful, non-deleted element — every Excalidraw element
 * type this app creates (text, shape, arrow, line, free draw, image,
 * frame, a page-link-carrying shape, a component-library element, a
 * template element, a connector label, a decision-branch node/arrow,
 * a sticky note) is a real, visible scene element, so "no live
 * elements" is sufficient without enumerating types by name — a board
 * with only soft-deleted elements (any of the above, later removed)
 * is still blank. See docs/WHITEBOARD_ONBOARDING.md.
 *
 * Deliberately excluded from this check (never considered "content"):
 * `AppState` values (background color, selection, viewport pan/zoom,
 * history), and any onboarding UI itself — onboarding is never
 * written into the scene at all (see `onboardingDismissal.ts`), so
 * there is nothing here to special-case for it.
 */
export interface BlankCheckElement {
  isDeleted?: boolean;
}

export function isMeaningfullyBlankWhiteboard(elements: readonly BlankCheckElement[]): boolean {
  return elements.every((element) => element.isDeleted === true);
}
