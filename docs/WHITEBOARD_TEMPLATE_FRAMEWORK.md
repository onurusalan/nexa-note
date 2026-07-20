# NexaNote Whiteboard Template Construction Framework

A reusable component library (`src/lib/whiteboard/templateComponents.ts`)
and a structural validator (`src/lib/whiteboard/templateValidation.ts`)
built on top of `designTokens.ts` (see
`docs/WHITEBOARD_DESIGN_SYSTEM.md`) — the "how" every built-in template
redesign in this session is constructed from, replacing the original
five raw `rect`/`ellipse`/`diamond`/`label`/`arrow` helpers.

## No Dependency on `@excalidraw/excalidraw`

Exactly like the module it replaces, every function here returns plain
data objects (`TemplateElementInput`). Excalidraw's own `restore()`
(already called whenever any scene loads) fills in every property not
specified — these functions only ever set what actually matters:
type, position, size, text, and the token-driven styling.

## Real Bound Text, Not Overlaid Text

The single most important structural upgrade over the original
templates: a "card" is a container shape with its title as a *bound*
text element — `containerId` on the text, `boundElements` on the
shape, the same relationship Excalidraw's own UI creates when you
double-click a shape to label it (`boundLabel`, the shared internal
helper every card/sticky/badge/header/node builder uses). This is a
real, functional difference, not just a visual one: a bound label
auto-centers, auto-wraps to its container's width, and is editable by
double-clicking the shape itself — the original templates' free
-floating text-on-top-of-a-shape pattern had none of these properties,
and is very likely the concrete cause behind the directive's "editing
them does not feel guided or intuitive" complaint.

## Component Functions

| Function | Produces |
|---|---|
| `createTitleBlock` | A page-level display title, optional subtitle |
| `createSectionHeader` | A short colored header bar with a bound, centered title |
| `createCard` | A container with a bound title, optional separate body text |
| `createSticky` | A single bound-label sticky note |
| `createBadge` | A small pill badge (priority/status/owner), auto-sized to its text |
| `createColumn` | A section container + header, returning a content-area rect to place cards into |
| `createSwimlane` | A horizontal lane with a left-hand label header |
| `createMatrix` | Four equally-sized quadrants with bound titles, optional axis labels |
| `createTimeline` | A connecting line + evenly-spaced markers with labels/dates |
| `createPersonaCard` | A photo placeholder + name/role |
| `createProcessStep` | A numbered step badge bound to a small circle, plus a labeled node |
| `createDecisionNode` | A diamond with a bound question label |
| `createConnector` | A point-to-point arrow using a named connector preset, optional midpoint label |
| `bindConnector` | Mutates an existing arrow + two shapes into a real reciprocal Excalidraw binding |
| `createLegend` | A swatch + label row per entry |
| `createFooterHint` | A single caption-styled usage-hint text element |
| `createCanvasFrame` | A real Excalidraw `frame` element (also the basis for presentation-mode navigation, a later phase) |
| `distributeHorizontally` / `distributeVertically` | Repositions a list of bounds into an evenly-gapped row/stack |
| `alignCenters` | Centers a list of bounds on the first item's horizontal center |
| `createGridLayout` | Computes evenly-spaced grid cell positions for a caller to place content into |

## Real Bugs Found and Fixed via Rendering the Templates

Structural validation (`validateScene`) and unit tests caught schema
-level problems but not rendering correctness — three real,
user-visible bugs were only caught by actually creating a whiteboard
from a redesigned template in a running app and looking at it
(the same "generate it for real, then look at it" discipline this
session already applied to PDF/DOCX export):

1. **Every free (unbound) text element rendered as an unreadably tiny,
   wrapped sliver.** `createText` didn't set `width`/`height` — an
   Excalidraw text element created interactively is measured via a
   live canvas context at creation time, but a static scene loaded
   from raw JSON has no equivalent measurement step, so width/height
   were left effectively undefined. Fixed by having every text element
   carry an explicit, estimated `width`/`height` (`estimateTextSize`).
2. **Long body/prompt text visibly overflowed past its card's right
   edge** (found on the SWOT Analysis template) — the estimated width
   was sized to fit the *text*, not the *card*, so nothing constrained
   it to the available space. Fixed with `createWrappedText`, which
   word-wraps the string itself (inserting real `\n` line breaks,
   matching how a real multi-line Excalidraw text element is
   represented) to fit a given `maxWidth`, now used for every card's
   body text.
3. **A large section container's title rendered vertically centered in
   the middle of the box, colliding with content placed inside it**
   (found on the Software Architecture template's "trust boundary"
   container) — `createCard` with no `body` always used the bound,
   centered-label path (correct for a small card, wrong for a large
   container meant to read like a section header). Fixed by adding an
   explicit `titlePosition: "top-left"` option, auto-selected whenever
   a `body` is present and available for callers (like a large,
   title-only boundary container) that want it without one.

## Real Bindings, Not Just Visual Proximity

`bindConnector(elements, arrowId, fromId, toId)` mutates all three
elements in place: `arrowEl.startBinding`/`endBinding` reference the
two shape ids, and each shape's own `boundElements` array is given a
back-reference to the arrow — the same *reciprocal* relationship
Excalidraw's own binding requires to keep a connector attached when
either endpoint shape is moved in the live editor. `createConnector`
itself stays a simple, pure point-to-point arrow builder; binding is
an explicit, separate, opt-in step (`findOrphanConnectors` in the
validator specifically checks that any binding that *is* declared is
reciprocal on both ends).

## Validation

`templateValidation.ts`'s `validateScene(elements)` runs seven real
structural checks and returns one combined result:

- **`findDuplicateIds`** — every element id must be unique.
- **`findInvalidBindings`** — every `containerId`/`startBinding`/
  `endBinding`/`boundElements[].id` must reference a real element in
  the same scene.
- **`findOrphanConnectors`** — an arrow's binding must be reciprocal
  (the target shape must list the arrow back in its own
  `boundElements`), or Excalidraw won't treat the connection as live.
- **`findEmptyTextLabels`** — no text element (bound or free) may have
  empty/whitespace-only text.
- **`findInvalidDimensions`** — every shape/frame must have positive
  width and height.
- **`findOutOfBoundsElements`** — every element must stay within a
  generous but real bounding box (catches an off-by-one-zero
  coordinate typo).
- **`findOverlappingPrimaryShapes`** — flags two *comparably-sized*
  shapes that are *near-fully* overlapping (≥90% of the smaller's
  area, and the smaller is ≥30% of the larger's area) — a real
  duplicate/mis-positioned-element bug. The size-ratio condition is
  what keeps this from false-flagging legitimate nested composition
  (a small step-number badge inside a much larger node, a header bar
  inside a much larger column) — only two shapes of *similar* size
  overlapping almost completely is ever flagged, since that's never an
  intentional design in this system.

## Testing

- `src/lib/whiteboard/__tests__/templateComponents.test.ts` — 29
  Vitest tests covering every builder function: correct bound-text
  relationships, correct element counts, content-area geometry for
  column/swimlane, matrix quadrant equal-sizing and optional axis
  labels, timeline marker spacing and optional date captions, real
  `bindConnector` reciprocal bindings (and a thrown error for a
  missing referenced id), layout-helper geometry (distribute/align/
  grid), and a stable-regeneration test (calling the same builder
  twice with identical input produces identical output — no
  hidden randomness/mutation).
- `src/lib/whiteboard/__tests__/templateValidation.test.ts` — 22
  Vitest tests exercising every validator function against both clean
  and deliberately broken scenes, including the specific "badge nested
  in a card corner must not be flagged" and "two near-duplicate
  same-size shapes must be flagged" cases that motivated the
  size-ratio refinement above (found via a real failing test during
  authoring — the first version of the overlap heuristic did
  false-flag a legitimate header-inside-column composition).
