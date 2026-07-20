# NexaNote Whiteboard Design Token System

A typed, tested set of typography/spacing/shape/connector/color tokens
(`src/lib/whiteboard/designTokens.ts`) every built-in template — and,
in a later phase, the customization panel — draws from, replacing the
ad hoc hex literals and per-call font sizes the original 20 templates
used (see `docs/WHITEBOARD_QUALITY_AUDIT.md` Findings 2, 4, 6).

## Why Tokens, Not Per-Template Values

Before this system, every template hand-picked its own font sizes
(28/22/20/18/16 all appeared with no documented scale) and colors
(`#ffc9c9`/`#b2f2bb`/`#a5d8ff`/... picked per call site, no named
role). A single source of truth means: a future visual tweak (e.g.
"cards should have slightly more internal padding") changes one
constant instead of 20 files, and every template automatically stays
internally consistent with every other one.

## Typography

`TYPOGRAPHY` is a `Record` of eight named tokens
(`displayTitle`/`sectionTitle`/`cardTitle`/`body`/`caption`/`label`/
`badge`/`stepNumber`), each `{fontSize, fontFamily}`. Excalidraw text
elements have no bold/weight axis — hierarchy is expressed through
size (and, at the shape layer, background/accent color), never
font-weight. `fontFamily` defaults to `FONT_FAMILY_NORMAL` (Excalidraw's
own constant value `2`, a Helvetica-like sans-serif) rather than its
own hand-drawn default (`1`, Virgil) — a deliberate choice for a
cleaner, more presentation-ready look, matching the directive's
"Miro-level polish" goal. `FONT_FAMILY_HAND_DRAWN`/`FONT_FAMILY_NORMAL`/
`FONT_FAMILY_CODE` are exported as named constants since Excalidraw's
own public schema documents these numeric values but this codebase
never had a reason to reference them before.

## Spacing

`SPACING` is a `Record` of seven named gaps (`sectionGap`/`cardGap`/
`innerPadding`/`titleSpacing`/`connectorSpacing`/`groupGap`/
`canvasMargin`), in Excalidraw's own coordinate units (roughly CSS
pixels at 100% zoom). Every dimension a template places should read
from this table rather than an inline magic number.

## Color Families

Ten named families (`neutral`/`gray`/`blue`/`indigo`/`purple`/`green`/
`teal`/`orange`/`red`/`yellow`), each with six roles:
`background`/`border`/`primaryText`/`secondaryText`/`accent`/
`mutedAccent`. Values follow the well-known, MIT-licensed Open Color
shade scale (the same palette the pre-existing template colors like
`#a5d8ff`/`#b2f2bb`/`#ffc9c9` already happened to be drawn from,
formalized here into named roles instead of scattered raw hex
literals) — no new dependency, the hex values are hand-written
constants, not an imported palette library.

### Dark Theme — No Second Color Set Needed

Excalidraw's own dark mode does not restyle individual elements —
`WhiteboardCanvas` just passes `theme` through to `<Excalidraw
theme={...}>`, which applies a CSS filter (brightness-invert +
hue-rotate) to the whole canvas, already verified working by this
app's existing dark-theme Playwright coverage. Every color in
`COLOR_FAMILIES` only needed to be chosen for good contrast in *light*
mode; there is no second "dark" hex value to author or keep in sync.

### Contrast, Verified by a Real Test, Not Eyeballed

`primaryText`/`secondaryText` are guaranteed WCAG-AA-compliant against
their family's `background` (≥4.5:1 for `primaryText`, ≥3:1 for
`secondaryText`) by a real computed-contrast-ratio unit test
(`designTokens.test.ts`), not just chosen to look reasonable. This
test caught three real failures during authoring — `green`'s original
`primaryText` (4.07:1), `orange`'s original `primaryText` (3.96:1),
and `yellow`'s original `primaryText`/`secondaryText` (2.83:1/2.34:1)
all failed the threshold on the first pass and were darkened until the
computed ratio actually passed, rather than being adjusted by eye.

## Shape Presets

`SHAPE_PRESETS` maps 13 named presets (`primaryCard`/`secondaryCard`/
`stickyNote`/`labelPill`/`sectionContainer`/`decisionNode`/
`processNode`/`startEndNode`/`timelineMarker`/`personaCard`/
`matrixQuadrant`/`columnHeader`/`callout`) to a visual treatment: a
default `colorFamily`, `roundness` (mirroring Excalidraw's own
`roundness` element property — `null` for sharp corners, a number for
Excalidraw's adaptive-radius rounding), `strokeWidth`, `fillStyle`,
and `roughness` (Excalidraw's own 0-2 "architect/artist/cartoonist"
sketchiness scale — every preset here uses `0`, the cleanest/most
professional setting, except `stickyNote`, which keeps `1` for a
slightly textured, real-sticky-note feel).

This module defines **what** each preset means; the builder functions
in `src/lib/whiteboard/templateComponents.ts` (see
`docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md`) define **how** to actually
construct Excalidraw elements from a preset — a deliberate separation
so the visual language (tokens) and the element-construction mechanics
(builders) can be tested independently.

## Connector Presets

`CONNECTOR_PRESETS` maps 6 named presets (`primaryArrow`/
`secondaryArrow`/`dashedDependency`/`decisionBranch`/
`timelineConnector`/`associationLine`) to a `colorFamily`,
`strokeStyle` (`solid`/`dashed`/`dotted`), `strokeWidth`, and
`endArrowhead` (`arrow`/`triangle`/`dot`/`null`) — so a flowchart's
decision branches, a roadmap's dependency lines, and a timeline's
connecting line can each look semantically distinct instead of every
connector in every template using one identical hardcoded black arrow
(Finding 5 in the quality audit).

## Testing

`src/lib/whiteboard/__tests__/designTokens.test.ts` — 14 Vitest tests:
every typography token has a positive font size and a valid Excalidraw
font-family value; `displayTitle`/`badge` are the largest/smallest
sizes; every spacing value is a positive integer with `cardGap` <
`sectionGap`; every color family has all six roles as valid hex
colors; **real computed WCAG contrast ratios** for `primaryText`
(≥4.5:1) and `secondaryText` (≥3:1) against `background`; `border` is
distinguishable from `background`; every shape/connector preset
references a real color family and has valid Excalidraw property
ranges.
