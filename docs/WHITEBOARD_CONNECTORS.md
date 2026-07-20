# NexaNote Whiteboard Connectors

Phase 8 (structural connector bindings) of the whiteboard interaction
directive. This document covers the binding migration and the
validator that proves it — **not** connector presets, connector
labels, or decision-branch creation UI, which remain not started (see
"Known limitations / not yet started" below, and
`docs/SESSION_HANDOFF.md`).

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

## Known limitations / not yet started

This phase covers real structural bindings and their proof only.
**Not implemented in this phase** (left for a dedicated follow-up,
rather than rushed and under-tested here):

- **Connector presets** (Standard/Soft Curved/Orthogonal/Dashed
  Dependency/Emphasis/Decision Branch/Association) as a user-facing
  menu — the template framework's existing `CONNECTOR_PRESETS`
  (`designTokens.ts`) already covers `primaryArrow`/`secondaryArrow`/
  `dashedDependency`/`decisionBranch`/etc. for template *authoring*,
  but there's no live editor UI to apply/change a preset on a selected
  arrow yet.
- **Connector labels** beyond the existing unbound-caption midpoint
  label `createConnector()` already supports for template authoring
  (used for "Yes"/"No" in Flowchart and Decision Tree) — no live
  editor UI to add/edit one on an arbitrary arrow yet.
- **Decision-branch actions** ("Add Yes branch" / "Add No branch" /
  "Add Yes and No branches" from a selected decision node) — not
  implemented.
- **Undo/redo for user-facing connector operations** — moot until the
  above exist; template-generation code itself has no runtime undo
  concern (matches the directive's own note that template generation
  doesn't need it).
