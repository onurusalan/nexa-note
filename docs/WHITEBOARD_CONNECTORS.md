# NexaNote Whiteboard Connectors

Phase 8 (structural connector bindings) and Phase 8.1 (connector
presets and editing UI) of the whiteboard interaction directive.
Connector labels and decision-branch creation UI (Phase 8.2/8.3)
remain not started (see "Known limitations / not yet started" below,
and `docs/SESSION_HANDOFF.md`).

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

## Known limitations / not yet started

**Not implemented yet** (left for a dedicated follow-up, rather than
rushed and under-tested here):

- **Connector labels** beyond the existing unbound-caption midpoint
  label `createConnector()` already supports for template authoring
  (used for "Yes"/"No" in Flowchart and Decision Tree) — no live
  editor UI to add/edit one on an arbitrary arrow yet (Phase 8.2).
- **Decision-branch actions** ("Add Yes branch" / "Add No branch" /
  "Add Yes and No branches" from a selected decision node) — not
  implemented (Phase 8.3).
- The connector panel does not expose raw stroke-thickness/arrowhead
  pickers beyond what the 7 presets set — a deliberate scope choice
  ("provide NexaNote's meaningful high-level choices,” not a rebuild
  of Excalidraw's own property panel), not an oversight.
