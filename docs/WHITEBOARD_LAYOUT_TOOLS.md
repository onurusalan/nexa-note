# NexaNote Whiteboard Layout Tools

Phase 6 of the "NexaNote whiteboard product experience completion"
work: smart alignment/spacing/arrangement tools for the current canvas
selection, reachable from the "Layout tools" toolbar button (a grid
icon) in the whiteboard editor.

## What it offers

All actions operate on the live selection (2+ eligible shapes needed
for align/match/stack/grid/Tidy; 3+ for distribute, since an equal-gap
operation is undefined for fewer):

- **Align**: left / horizontal center / right / top / vertical center
  / bottom
- **Distribute**: horizontally / vertically — equal gaps between
  elements, computed from the outermost two elements' span, not a
  fixed spacing constant
- **Match size**: width / height, matched to the largest selected
  element on that axis
- **Stack**: horizontally / vertically, with a fixed gap, sharing a
  common top/left edge
- **Arrange grid**: a configurable column count, reading-order
  placement (top-to-bottom, then left-to-right within a row)
- **Tidy Selection**: a one-click cleanup — arranges the selection
  into a roughly-square grid (`ceil(sqrt(n))` columns), preserving
  reading order, without changing any element's size
- **Diagram auto-layout**: "Flow top-to-bottom" / "Flow left-to-right"
  — a real graph layout driven by the selection's arrow connections,
  not a heuristic distribution

Every action is one `updateScene()` call and therefore one real undo
step, using the same `commitSceneTransform()` helper (renamed from
`commitCustomization()`, since it's now shared by both features — see
`docs/WHITEBOARD_CUSTOMIZATION.md`) and the same `bumpVersion()`
integration that fixed the customization undo bug.

## What's eligible, and what's never touched

`layoutable()` (`src/lib/whiteboard/layoutTools.ts`) filters the
selection to unlocked, non-connector (non-arrow/non-line) elements —
locked elements and connectors are never directly repositioned by
align/distribute/stack/grid. A locked element simply stays out of the
computation entirely (not counted, not moved); connectors are instead
kept attached via reattachment (below).

## Connector reattachment — a real bug found and fixed, not assumed away

Excalidraw only recomputes a bound arrow's rendered geometry from its
`startBinding`/`endBinding` in response to its own interactive drag
handlers. A bulk, non-interactive reposition via `updateScene()`
(exactly how every function in this module applies its changes) moves
a shape's `x`/`y` without Excalidraw ever re-deriving the arrow's
`points` from the new position — the arrow would otherwise visually
detach and stay put, even though its binding IDs are still "correct."

`reattachConnectors()` explicitly recomputes the position of every
arrow whose bound shape(s) are present among the given elements,
whenever a layout function moves or resizes a shape, so "keeps
connectors attached" is a real, tested property of every function in
this module (`layoutTools.test.ts`'s `reattachConnectors` and
`layoutDiagram` describe blocks), not an assumption about Excalidraw's
own behavior carried over from customization.

**Known, documented limitation**: reattachment treats every bound
shape as a rectangle for anchor-point purposes (a simplification for
ellipse/diamond shapes — anchor points land on the bounding box edge,
not the visual ellipse/diamond outline) and always straightens the
connector to a single two-point segment between the two shape edges —
a hand-routed multi-point connector loses its custom routing once its
endpoints move. This is in scope for bulk layout, not connector
routing (that's Phase 8 — connector improvements).

## Diagram auto-layout: real graph layout, or a clear refusal

`layoutDiagram()` only ever does one of two things: apply a real,
correct layered layout, or refuse and report why — it never produces
a best-effort/misleading arrangement for a selection that isn't
actually eligible:

- Every arrow in the selection must be bound (`startBinding`/
  `endBinding`) to two shapes that are also in the selection. A
  free-floating arrow, or one bound to a shape outside the selection,
  causes a full refusal with a specific message, not a partial layout.
- The resulting graph must be acyclic (a topological/Kahn's-algorithm
  layering pass; a true cycle is detected and refused).
- A selection of shapes with **no** connectors between them at all is
  a valid trivial graph — every node lands in the same layer — and is
  laid out successfully, not refused (there is nothing invalid about
  wanting to line up a set of disconnected shapes).
- Direction ("Flow top-to-bottom" / "Flow left-to-right") only changes
  which axis is the "layer" axis; layer contents are placed in a
  simple perpendicular sequence.

**Known limitation, not built-in-template-testable today**: none of
the 20 built-in templates' connectors currently use real Excalidraw
bindings (`templates.ts` calls the coordinate-only `createConnector()`,
never the separately-exported `bindConnector()` helper that would set
`startBinding`/`endBinding`) — a pre-existing gap discovered while
building this feature, out of this phase's scope to fix (connector
binding is Phase 8's concern). Diagram auto-layout is fully
functional today for a user's own hand-connected shapes (Excalidraw's
own drag-to-bind arrow interaction sets real bindings), verified via
Playwright by drawing real shapes and an arrow in the running app —
just not yet exercisable against a built-in template out of the box.

## Testing

- `src/lib/whiteboard/__tests__/layoutTools.test.ts` (25 tests) —
  every align/distribute/match/stack/grid/tidy function, connector
  reattachment geometry, and `layoutDiagram`'s layering, direction,
  cycle-refusal, and unbound-connector-refusal behavior.
- `e2e/whiteboardLayoutTools.spec.ts` (6 tests, real WebKit browser) —
  panel enablement thresholds, a real Align Top verified via
  `.excalidraw` export (plus its one-undo-step revert), Tidy Selection
  producing non-overlapping results, the diagram-layout limitation
  message for an unbound connector, successful trivial-graph layout,
  and a no-external-network-request check.

**A real, unrelated e2e-harness bug was found and worked around while
building this spec, not app code**: Excalidraw's own floating style
panel (shown whenever a drawing tool is selected) renders over the
left portion of the canvas and intercepts synthetic pointer events
aimed at that region — a shape "drawn" there via `page.mouse` silently
produces no element. Existing whiteboard e2e tests that draw a single
shape happened not to notice (they only check for the "Saved"
indicator and a successful reload, never the actual element count).
Every draw operation in `whiteboardLayoutTools.spec.ts` targets the
right/lower portion of the canvas, clear of that panel, and this
finding is left here for any future spec that draws shapes
programmatically.

## Decision-branch elements (Phase 8.3)

A branch's target node and connector are plain tagged shapes/arrows —
`reattachConnectors()` and `layoutDiagram()` handle them exactly like
any other bound shape/connector, with no branch-specific code. See
[WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md) "Phase 8.3".

## Known limitations

- No drag-to-reorder or manual override of Tidy Selection's grid
  shape; it always uses `ceil(sqrt(n))` columns.
- Arrange Grid's column count is a plain number input, not validated
  against selection size (a column count larger than the selection
  just leaves later rows empty, which is harmless).
