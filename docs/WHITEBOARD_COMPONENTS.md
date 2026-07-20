# NexaNote Whiteboard Component Library

Phase 7 of the "NexaNote whiteboard interaction completion" work: a
searchable library of reusable, editable component patterns,
reachable from the "Components" toolbar button (a shapes icon) in the
whiteboard editor.

## Scope

18 components across the 6 required categories (Planning, Meetings,
Product, Software, Diagram, Education) — 3 per category. This is a
deliberately smaller set than the full ~50-item wishlist in the
originating directive: each component here is a real, distinct,
reusable pattern built and tested to the same standard as a
template element, rather than padding the count with near-duplicates
(e.g. "Vote dot" and "Follow-up item" as separate near-identical pill
badges). Extending categories with more components later is additive
— see `src/lib/whiteboard/whiteboardComponents.ts`'s
`WHITEBOARD_COMPONENTS` array, which any new entry joins without
touching the browser UI, insertion logic, or metadata validation.

## Real elements, not flattened images

Every component is built from the same `templateComponents.ts`
functions the 20 built-in templates use (`createCard`, `createBadge`,
`createPersonaCard`, `createProcessStep`, `createDecisionNode`) — real
Excalidraw shape + bound-text element groups, immediately editable by
double-clicking after insertion, exactly like a template element. No
component is a PNG/SVG snapshot.

Because these builders already call `applyShapePreset()` internally
(the same function that tags every template shape with
`templateMetadata.ts`'s `customData`), every inserted component is
automatically recognized by the customization panel and layout tools
with no separate wiring — inserting a component then opening
"Customize template" immediately shows it as an in-scope, taggable
element.

## Instance IDs

A template is built once per whiteboard; a component can be inserted
many times into the same live scene. Every builder in
`WHITEBOARD_COMPONENTS` takes a caller-supplied `idPrefix` and derives
every element's id from it — `WhiteboardEditorView.tsx`'s
`handleInsertComponent()` generates a fresh `crypto.randomUUID()` per
insertion (the same ID-generation pattern already used elsewhere in
the app, e.g. `src/domain/common.ts`), so two insertions of the same
component — or a hundred — never collide.

## Insertion mechanics

1. **Position**: computed from Excalidraw's own exported
   `viewportCoordsToSceneCoords()` against the live `AppState`
   (`offsetLeft`/`offsetTop`/`width`/`height`/`scrollX`/`scrollY`/
   `zoom`) — never a fixed document coordinate. A fixed `0,0` would
   land the component off-screen for any board the user has panned or
   zoomed away from its origin.
2. **Predictable offset for repeats**: `computeComponentInsertPosition()`
   (`whiteboardComponents.ts`) offsets each successive insertion by a
   small diagonal step, cycling back to zero after 8 inserts rather
   than drifting indefinitely — repeatedly inserting the same
   component doesn't stack every copy exactly on top of the last one,
   and doesn't wander off-screen either.
3. **Normalization**: a component's plain-object elements are run
   through Excalidraw's own exported `restoreElements()` before being
   merged into the live scene — the same normalization
   (`version`/`versionNonce`/`seed`/etc.) every other element on the
   board already has, since these are freshly built objects that
   never went through Excalidraw's own creation path. Skipping this
   step was considered and rejected: it's the same class of gap that
   caused the Phase 5 undo bug (missing/incorrect Excalidraw
   bookkeeping fields), so this phase applies that lesson proactively
   rather than waiting to rediscover it.
4. **One undo step**: the merge is a single `updateScene()` call with
   `CaptureUpdateAction.IMMEDIATELY`, matching every other scene
   mutation in the editor.

## Component browser

`WhiteboardComponentBrowser.tsx` — search box, a category filter
(`All` + the 6 categories), a "Recently used" section (from
`recentComponents.ts`, a small bounded `localStorage` history — a
plain UI preference, not whiteboard data, so it never creates a
whiteboard revision), and a plain list of matching components with an
Insert button each.

**No live Excalidraw preview per item** — each row is a compact text
preview (name + description), not a rendered thumbnail. A real visual
preview mechanism is Phase 9's concern (template gallery); duplicating
that work ahead of time here was deliberately avoided.

## Testing

- `src/lib/whiteboard/__tests__/whiteboardComponents.test.ts` (20
  tests) — every component builds a structurally valid, non-empty
  element list; no duplicate ids within one build or across two
  insertions of the same component; every shape carries real
  template-origin metadata; bound text references a real container id
  present in the same build; no component references a remote asset;
  moving the insertion origin moves every element in the group;
  search/filter/lookup correctness; insertion-position math including
  the offset cycle.
- `src/lib/whiteboard/__tests__/recentComponents.test.ts` (5 tests) —
  ordering, de-duplication-by-moving-to-front, bounded length,
  never throwing on corrupted storage.
- `e2e/whiteboardComponents.spec.ts` (5 tests, real WebKit browser) —
  search/category filtering, **a real insertion verified via
  `.excalidraw` export showing both an increased element count and the
  actual inserted text** (not just that the Insert button exists and
  is clickable), persistence across a full reload, recently-used
  tracking, and a no-external-network-request check.

## Decision-branch compatibility (Phase 8.3)

The "Decision node" component is tagged the same way
`createDecisionNode()` tags a template-authored one
(`shapePreset: "decisionNode"`), so once inserted it's immediately
recognized by `isDecisionNode()` — the "Decision branch" toolbar panel
works on it exactly like a template's decision node, with no special
casing. See [WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md)
"Phase 8.3".

## Blank-whiteboard onboarding (Phase 10)

The blank-whiteboard starter surface's "Open component library"
action opens this exact same browser (`handleOpenComponentBrowser`) —
there is no second, simplified component list inside onboarding. See
[WHITEBOARD_ONBOARDING.md](WHITEBOARD_ONBOARDING.md). The same
viewport-aware `computeComponentInsertPosition()` insertion math this
module defines is also reused directly by onboarding's own sticky/
text/diagram-node/page-link-card starter actions.

## Known limitations

- 18 components, not the full wishlist — see "Scope" above.
- No drag-and-drop from the browser onto a specific canvas point;
  insertion always targets the (offset) viewport center.
- No per-component large preview image yet (Phase 9 territory).
