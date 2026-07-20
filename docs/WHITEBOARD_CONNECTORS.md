# NexaNote Whiteboard Connectors

Phase 8 (structural connector bindings), Phase 8.1 (connector presets
and editing UI), and Phase 8.2 (reliable connector labels) of the
whiteboard interaction directive. Decision-branch creation UI (Phase
8.3) remains not started (see "Known limitations / not yet started"
below, and `docs/SESSION_HANDOFF.md`).

## The problem this fixes

Before this phase, every arrow in the 20 built-in templates was drawn
as a pair of raw coordinates (`createConnector(id, [x1,y1], [x2,y2])`)
with no `startBinding`/`endBinding` at all. The arrow visually touched
its shapes at template-authoring time, but Excalidraw had no actual
relationship recorded — moving the shape in the live editor would
leave the arrow exactly where it was originally drawn, silently
detached. **A connector visually touching a shape is not a bound
connector.**

## The Excalidraw relationship model this relies on

- An arrow's `startBinding`/`endBinding` each hold
  `{ elementId, focus, gap }` — which shape it's bound to, where along
  that shape's edge (`focus`), and how far to keep the endpoint offset
  from the shape's boundary (`gap`).
- Reciprocally, the bound shape's own `boundElements` array must list
  `{ id: <arrowId>, type: "arrow" }` — Excalidraw (and this codebase's
  own validator) treats a one-sided reference as broken.
- Bound *text* (a card's title) uses the same `boundElements`
  mechanism with `type: "text"` and the text element's own
  `containerId` pointing back — a separate, already-existing
  relationship (`createCard`/`boundLabel`) untouched by this phase.
- This codebase never uses Excalidraw's `elbowed` arrow type or
  Excalidraw's own live drag-to-bind interaction for *templates*
  (those are only built once, offline, as data) — bindings are
  constructed directly via `bindConnector()` (see below). A user's own
  hand-drawn connectors, dragged in the live editor, get real bindings
  from Excalidraw's own interaction code, unaffected by this phase.

## `bindConnector()` — the migration mechanism

`src/lib/whiteboard/templateComponents.ts` already exported
`bindConnector(elements, arrowId, fromId, toId)` (built during the
Phase 2–4 design-token/framework work) but **no template ever called
it** — this was the exact gap this phase closes. It mutates all three
elements in place: sets the arrow's `startBinding`/`endBinding`, and
appends a reciprocal `boundElements` entry on both the source and
target shape. It's called once per structural connector, right after
that connector (and both shapes) already exist in the template's
`elements` array.

## Structural vs. decorative — the audit

Every line/arrow across all 20 built-in templates, classified. Only
**structural** connectors were bound; nothing else was touched, and no
arrow was added anywhere it didn't already exist.

| Template | Structural connectors | Decorative-only lines | Bound? |
|---|---|---|---|
| Kanban Board | 0 | — | n/a |
| SWOT Analysis | 0 | — | n/a |
| Retrospective | 0 | — | n/a |
| **Mind Map** | 4 (center → each branch) | — | ✅ |
| **Flowchart Starter** | 5 (start→process→decision→{end, rework}, rework→decision) | — | ✅ |
| Project Roadmap | 0 | — | n/a (footer hint suggests the *user* may hand-draw a dependency arrow; the template itself has none) |
| **User Journey** | 3 (sequential stage headers) | 1 (`journey-emotion-curve`, a multi-point trend polyline — not a two-node edge) | ✅ (structural only) |
| Business Model Canvas | 0 | — | n/a |
| **Organization Chart** | 3 (CEO → each report) | — | ✅ |
| **Decision Tree** | 2 (root → Yes, root → No) | — | ✅ |
| Timeline | 0 | 1 (the timeline axis, from `createTimeline()` — a decorative axis, not a graph edge) | n/a |
| Weekly Planning | 0 | — | n/a |
| **Goal Planning** | 5 (main goal → each branch) | — | ✅ |
| Study Plan | 0 | — | n/a |
| Product Planning | 0 | — | n/a |
| Meeting Agenda | 0 | — | n/a |
| **Software Architecture** | 6 (client→api→{auth,core}, auth→db, core→{queue,external}) | — | ✅ |
| Pros and Cons | 0 | — | n/a |
| Eisenhower Matrix | 0 | — | n/a |
| Customer Persona | 0 | — | n/a |

**28 structural connectors migrated across 7 templates.** The other 13
templates genuinely have no arrows at all (not "arrows that should
have been bound and weren't") — confirmed by grepping every
`createConnector(...)` call site in `templates.ts`, not assumed.

This exact table is enforced by a real test —
`templates.test.ts`'s "every template's structural (bound) connector
count matches the Phase 8 connector audit" — which asserts the exact
per-template count of arrows carrying *both* a `startBinding` and
`endBinding`, so any future template edit that silently adds, removes,
or unbinds a structural connector fails a test, not just a docs drift.

## The structural validator

`src/lib/whiteboard/templateValidation.ts`'s `validateScene()` (already
run against all 20 templates in `templates.test.ts`) now checks, in
addition to what already existed:

- `findInvalidBindings` (pre-existing): every `startBinding`/
  `endBinding`/`containerId`/`boundElements[].id` reference points at
  a real element in the same scene — catches a missing source/target.
- `findOrphanConnectors` (pre-existing): every bound arrow's target
  shape reciprocally lists it in its own `boundElements` — catches a
  one-sided binding.
- `findSelfBoundConnectors` (new this phase): a connector's
  `startBinding` and `endBinding` are never the same element.
- `findDuplicateBoundElementReferences` (new this phase): a shape's
  `boundElements` never lists the same connector id more than once.

All 28 migrated connectors pass every check — proven by the existing
"every template passes full structural validation" test, which now
also exercises the two new checks.

## Movement, resize, auto-layout, and component-binding proof

Real proof, not the mere existence of binding ids —
`src/lib/whiteboard/__tests__/templateConnectors.test.ts` runs, against
every one of the 7 templates with structural connectors:

- **Movement**: move a connector's bound source shape via
  `reattachConnectors()` (the same Phase 6 function layout tools
  already use) and confirm the connector's own geometry actually
  changes — not just that the binding ids survive.
- **Resize**: grow a bound shape's width and confirm the connector's
  start point is recomputed from the new box, not the stale one.
- **Save/reload**: a JSON round-trip (`JSON.parse(JSON.stringify(...))`,
  the same serialization path a real save/reload goes through)
  preserves every binding.
- **Diagram auto-layout**, against the 5 templates the directive names
  (Mind Map, Flowchart, Organization Chart, Decision Tree, Software
  Architecture): the 4 genuinely acyclic ones (Mind Map, Organization
  Chart, Decision Tree, Software Architecture) lay out successfully in
  *both* directions, with every node, every connector, and every
  bound text element still present afterward. **Flowchart Starter
  contains a real, intentionally-authored cycle** — its "Address
  feedback" rework loop (`decision → rework`, `rework → decision`) —
  and `layoutDiagram()` correctly refuses it with a cycle-specific
  limitation message, proving the cycle detector catches a genuine
  authored cycle, not just a synthetic test fixture.

## Component compatibility (Phase 8.7)

The 6 diagram-node-shaped Phase 7 components (`client-node`,
`api-node`, `database-node`, `process-node`, `decision-node`,
`start-end-node`) were verified as real, valid `bindConnector()`
targets after insertion: two instances of each are built, a connector
is bound between them, and the result passes the same structural
validator templates do — plus a movement test confirming the
connector reattaches correctly. Not every component needs to be
connector-compatible (a persona card or priority badge isn't a graph
node), and none were forced to be.

## Phase 8.1 — Connector presets and editing UI

The "Connector style" toolbar button opens a panel
(`WhiteboardConnectorPanel.tsx`) that applies one of 7 named presets
to the currently-selected arrow(s), or reverses a single arrow's
direction.

### The 7 presets, and what they map onto

`CONNECTOR_UI_PRESETS` (`designTokens.ts`) is a display-name layer
over the *same* `CONNECTOR_PRESETS` template authoring already uses —
not a second preset system. Two presets needed new, real Excalidraw
properties added to `ConnectorPreset` (both optional, so every
existing template-authoring preset is unaffected):

| UI label | `CONNECTOR_PRESETS` key | New Excalidraw property used |
|---|---|---|
| Standard | `primaryArrow` (reused as-is) | — |
| Soft Curved | `softCurved` (new) | `roundness: { type: 2 }` — Excalidraw's own `ROUNDNESS.PROPORTIONAL_RADIUS`, the same value its own "curved" line/arrow edge style uses |
| Orthogonal | `orthogonal` (new) | `elbowed: true` — a real field on `ExcalidrawArrowElement`, verified by reading the installed package's own type declarations before use |
| Dashed Dependency | `dashedDependency` (reused as-is) | — |
| Emphasis | `emphasis` (new) | thicker stroke (4) + `red` accent + triangle head — no new property, just a bolder combination of existing ones |
| Decision Branch | `decisionBranch` (reused as-is) | — |
| Association | `associationLine` (reused as-is) | — |

Every mapped property is a real, already-supported Excalidraw element
field — nothing is simulated with an unrelated decorative element.

### `applyConnectorPreset()` — pure, scoped, and safe

`src/lib/whiteboard/connectorEditing.ts`, the same pure-transform
shape as `applyCustomization.ts`/`layoutTools.ts`: only ever touches
elements that are both `type === "arrow"` and in the given selection
— a non-arrow in the same selection (e.g. a shape selected alongside
an arrow) is safely skipped, not an error. Only ever assigns
`strokeColor`/`strokeStyle`/`strokeWidth`/`endArrowhead`/`roundness`/
`elbowed` — never touches `points`/bindings/`id`/`customData`, so a
template-tagged connector keeps its customization-panel metadata
after a preset is applied. Multi-arrow selections apply the same
preset to every selected arrow in one call.

### `reverseConnectorDirection()`

Swaps `startBinding`/`endBinding` (the real source/target
relationship, not just the arrowhead) and `startArrowhead`/
`endArrowhead`, and re-anchors `points` so the connector's visual
start/end scene positions swap without the line jumping elsewhere.
Reversing a multi-arrow selection at once has no single sensible
meaning, so the panel only enables "Reverse direction" when exactly
one arrow is selected — this is a real UI constraint
(`WhiteboardEditorView.tsx`'s `reversibleArrowId`), not an
unimplemented corner.

### Commit integration

Both operations go through the same `commitSceneTransform()` +
`bumpVersion()` path Phase 5/6/7 already established — one
`updateScene()` call, one real undo step, regardless of how many
arrows changed.

### Customization-system interaction (documented, not newly solved)

Applying a broad "Customize template" preset (whole-scene/template
scope) already overwrites every tagged shape/connector's style — that
behavior predates this phase and is unchanged by it. A connector
individually restyled via this panel will be overwritten the same way
any individually-restyled shape already was if the user later runs a
broad template customization — this is existing, consistent behavior,
not a new gap this phase introduces or needs to solve.

### Testing

- `src/lib/whiteboard/__tests__/connectorEditing.test.ts` (13 tests) —
  every preset's property mapping, selection scoping (arrow-only,
  selected-only), immutability, and `reverseConnectorDirection`'s
  binding/arrowhead swap and geometry correctness.
- `e2e/whiteboardConnectorPanel.spec.ts` (4 tests, real WebKit
  browser) — panel states, a real preset application verified via
  `.excalidraw` export (including that the binding survives a pure
  restyle) as one undo step, a real binding-swap verified via export,
  and a no-external-network-request check. Built on the Flowchart
  Starter template's already-real `flow-arrow-1` binding rather than
  hand-drawing a fresh arrow in the test — see the next section.

**A real, unrelated e2e-harness finding**: a freshly hand-drawn arrow
between two rectangles only gets a real Excalidraw auto-binding if the
drag includes an intermediate `mouse.move` before the final
mouse-up — a single start-to-end drag (even with Playwright's `steps`
option) reaches the target shape's edge without ever triggering
Excalidraw's hover-based bind-highlight detection, producing a
visually-touching but structurally *unbound* arrow. This reproduced
inconsistently across runs even after adding the intermediate move,
so the connector-panel e2e spec instead selects the Flowchart
template's already-verified-real `flow-arrow-1` (via a precise click
at its known scene coordinates) rather than depending on hand-drawn
binding reliability for an unrelated feature's tests.

## Phase 8.2 — Reliable connector labels

### Capability audit (from the installed package's own type declarations, not assumed)

`node_modules/@excalidraw/excalidraw/dist/types/excalidraw/element/types.d.ts`:

```ts
export type ExcalidrawTextContainer =
  | ExcalidrawRectangleElement
  | ExcalidrawDiamondElement
  | ExcalidrawEllipseElement
  | ExcalidrawArrowElement;
```

An arrow is a first-class bound-text container — the exact same
`containerId`/`boundElements` relationship a card's bound title
already uses (`boundLabel()` in `templateComponents.ts`). Excalidraw's
data model has **no native start/end label concept**: a container
holds at most one bound text element, full stop. This is a hard
capability boundary, not a NexaNote limitation to work around — so
this phase implements exactly one reliable, real, structurally bound
middle label per connector, and the panel never exposes start/end
label controls (there is nothing to build them out of).

`_ExcalidrawElementBase` also declares `isDeleted: boolean` — the
package's own soft-delete convention, confirmed the same way, used
for label removal (below) rather than filtering elements out of the
array.

### `connectorLabels.ts` — pure, upserting, reciprocal

`setConnectorLabel(elements, arrowId, text)`: creates a real bound
text element (`containerId: arrowId`, `textAlign: "center"`,
`verticalAlign: "middle"`, centered on the arrow's current midpoint,
sized via the same `estimateTextSize()` helper `templateComponents.ts`
already uses for authoring-time text) and a reciprocal
`boundElements` entry on the arrow. Calling it again on an
already-labeled arrow **upserts in place** (same deterministic id,
`${arrowId}-label`) rather than creating a second label — the panel
exposes this as one "Add/edit label" flow rather than two, since the
underlying operation is identical either way.

`removeConnectorLabel(elements, arrowId)`: soft-deletes the label
(`isDeleted: true`) and drops the arrow's reciprocal reference, so
neither side keeps a dangling pointer to the other.

Both extend the structural validator (`templateValidation.ts`) with
two new checks — `findLabelsOnInvalidContainerType` (a text element's
`containerId` must reference a real container type: rectangle/
diamond/ellipse/arrow, never another text/image/frame) and
`findDuplicateContainerLabels` (a container may have at most one
*live* bound text) — and the pre-existing `findInvalidBindings`/
`findOrphanConnectors` checks were made `isDeleted`-aware, so a live
label can never reference a soft-deleted connector, and a soft-deleted
connector's own now-also-deleted label is correctly excluded from
reciprocal-reference checks rather than falsely flagged.

### Multi-selection scope (deliberate, documented)

Label controls (quick labels, custom text, remove) are only enabled
when **exactly one** arrow is selected — the same constraint
`reverseConnectorDirection` already established in Phase 8.1. A
custom label applied to several different arrows at once would either
silently overwrite each with the same text (surprising) or need a
separate confirmation workflow the directive itself warns against
("Custom text should not silently overwrite multiple different
labels"); scoping to one arrow sidesteps the ambiguity entirely rather
than building a workflow around it.

### `reattachConnectors()` — labels now move with their arrow

The same `layoutTools.ts` function that already recomputes a bound
arrow's geometry after its shape moves (Phase 6) was extended to also
recenter any bound label on the arrow's *new* midpoint in the same
pass — for the identical underlying reason arrows themselves needed
explicit reattachment: Excalidraw only recalculates a bound element's
rendered position from its container via its own interactive drag
handlers, not from a raw `updateScene()` data replacement. Verified
by dedicated tests in `layoutTools.test.ts` and, live, by the e2e
spec's node-movement scenario.

### A real, significant bug found and fixed: brand-new elements need `restoreElements()`, not `bumpVersion()`

`commitSceneTransform()` (`WhiteboardEditorView.tsx`) — the shared
commit path Phase 5's customization panel introduced and Phases 6–8.1
all reused — only ever handled *existing* elements changing. Adding a
connector label is the first operation in this codebase that commits
a **brand-new** element through this path (Phase 7's component
insertion has its own separate, correct `restoreElements()` call;
customization/layout/connector-preset operations only ever restyle
elements that already exist).

`bumpVersion()` increments an element's *existing* `version` field —
called on a freshly-created plain object with no `version` at all, it
computes `undefined + 1`, i.e. `NaN`. `JSON.stringify(NaN)` silently
serializes as `null`, which is exactly what a real Playwright test
caught in the exported scene (`"version": null`) — and, worse, a
`NaN` "current version" fails every version-comparison check
Excalidraw's own reconciliation performs, so it silently **rejected
every subsequent update** to that element: a "Remove label" action
immediately after "Add label" appeared to do nothing at all, because
Excalidraw was refusing to accept the change against a corrupted
baseline.

Fixed in `commitSceneTransform()` itself (not worked around in this
feature's own code) by comparing elements **by id** against the
original scene (not by array index, which also breaks the moment an
array's length changes) and routing brand-new elements through
`restoreElements()` — the same normalization Phase 7's component
insertion already uses — while existing changed elements still go
through `bumpVersion()` as before. This is shared infrastructure, so
every future feature that adds new elements through this path
(**including Phase 8.3's decision-branch creation**, which will add a
node + arrow + label together) benefits automatically.

### Testing

- `src/lib/whiteboard/__tests__/connectorLabels.test.ts` (14 tests) —
  add/edit/remove, reciprocal relationships, Unicode/Turkish text,
  midpoint positioning, empty-text/invalid-target no-ops, immutability,
  passing every relevant structural validator check.
- `src/lib/whiteboard/__tests__/templateValidation.test.ts` — 8 new
  tests for the two new checks plus `isDeleted`-awareness in the two
  pre-existing binding checks.
- `src/lib/whiteboard/__tests__/layoutTools.test.ts` — 3 new tests for
  label repositioning in `reattachConnectors()`.
- `e2e/whiteboardConnectorLabels.spec.ts` (4 tests, real WebKit
  browser) — a quick label creating a real bound text element
  (verified via export structure, not just a click succeeding); a
  custom Turkish label surviving reversal, node movement, *and* a full
  reload in sequence; label removal soft-deleting and clearing the
  reciprocal reference; PNG/SVG export succeeding with a labeled
  connector present. This is also the suite that caught the
  `commitSceneTransform` bug above — "Remove label" silently not
  working was a real, reproducible failure before the fix, not a
  flaky test.

## Known limitations / not yet started

**Not implemented yet** (left for a dedicated follow-up, rather than
rushed and under-tested here):

- **Decision-branch actions** ("Add Yes branch" / "Add No branch" /
  "Add Yes and No branches" from a selected decision node) — not
  implemented (Phase 8.3).
- The connector panel does not expose raw stroke-thickness/arrowhead
  pickers beyond what the 7 presets set — a deliberate scope choice
  ("provide NexaNote's meaningful high-level choices,” not a rebuild
  of Excalidraw's own property panel), not an oversight.
- Labels are middle-only, by Excalidraw's own data-model limit (see
  "Capability audit" above) — this is not planned to change unless the
  installed Excalidraw version itself adds a different model.
