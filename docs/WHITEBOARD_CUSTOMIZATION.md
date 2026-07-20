# NexaNote Whiteboard Template Customization

Phase 5 of the "NexaNote whiteboard product experience completion"
work: a curated restyling tool for whiteboards built from templates,
reachable from the "Customize template" toolbar button (a palette
icon) in the whiteboard editor.

## Why a curated preset picker, not a property panel

Excalidraw already has its own per-element property panel (fill,
stroke, font, etc.) for one-at-a-time editing. This feature is a
different, complementary tool: apply one coherent, professionally
designed look to every template-authored element on the board (or a
scoped subset of it) in a single action, without hand-tuning dozens of
individual shapes. It never replaces or duplicates Excalidraw's own
panel.

## How template elements are identified

Every element the template framework builds (`templateComponents.ts`)
is tagged with a small, versioned metadata object in Excalidraw's own
`customData` field — a first-class field `restoreElement`,
`serializeAsJSON`, export, and the backup/recovery pipeline all
already preserve without any NexaNote-specific handling. See
`src/lib/whiteboard/templateMetadata.ts`:

```ts
{
  nexanote: {
    version: 1,
    role: "shape" | "text" | "connector",
    originalColorFamily: ColorFamilyName,
    shapePreset?: ShapePresetKey,
    connectorPreset?: ConnectorPresetKey,
    typographyKey?: TypographyKey,
    colorRole?: "primaryText" | "secondaryText",
  }
}
```

`readTemplateMetadata()` validates every field (correct version,
known role, known color family) before trusting it, and returns
`null` — never throws — for anything else: untagged elements
(raster images, imported `.excalidraw` shapes, hand-drawn user
elements), unrelated `customData`, or a future/incompatible metadata
version. This is what makes broad scopes ("Entire whiteboard") safe
to offer: "every template element" never means "every element."

A user's own drawings, pasted images, imported shapes, and anything
from a future component library that isn't tagged are structurally
invisible to this feature — not filtered out by a heuristic, but
never matched by `readTemplateMetadata()` in the first place.

## The 7 style presets

`src/lib/whiteboard/customizationPresets.ts` defines 7 named,
coherent presets, each specifying how to render a shape, text color,
and connector color for any of the 10 design-token color families,
plus a canvas background and font scale:

- **Minimal** — near-flat, thin strokes, muted text
- **Professional** — the existing template design language (the
  baseline "default" look)
- **Modern** — remaps several color families to fresher equivalents
  (e.g. blue→indigo, green→teal) for a more contemporary palette
- **Colorful** — bold fills, full-saturation accents
- **Soft Pastel** — light fills, soft borders
- **Dark Presentation** — dark canvas, near-black/saturated shape
  fills, white text — every family/preset combination is verified
  by an automated WCAG contrast test (≥4:1 for primaryText-on-shape)
- **High Contrast** — maximum accessibility contrast

Every preset's output color, for every one of the 10 color families,
is checked by `customizationPresets.test.ts` for valid hex and
(where text is involved) real WCAG contrast — this is what caught and
led to fixing a real accessibility bug in the initial Dark
Presentation preset (`teal`'s original text/background pairing was
only 3.95:1, below the 4:1 threshold).

## Scope

Three explicit, labeled scopes (`applyCustomization.ts`,
`CustomizationScope`):

- **Selected elements only** — restyles only currently-selected,
  tagged elements. Disabled (with a live "N selected" count) when
  nothing tagged is selected.
- **Original template elements** / **Entire whiteboard** — both mean
  "every template-tagged element currently on the board." Kept as
  two distinct, clearly labeled options rather than collapsed into
  one, since a future component library may want to distinguish "the
  original template" from "everything template-tagged" (e.g. after a
  component was dropped in later). Today they behave identically.

`applyCustomization()`/`resetTemplateStyling()` are pure functions:
they take an elements array and return a new array where only
in-scope, tagged elements are replaced with restyled copies —
untagged and out-of-scope elements are returned by the same object
reference, unchanged.

## What is never touched

By construction — `restyleElement()`/`restoreOriginalStyle()` only
ever assign `backgroundColor`, `strokeColor`, `roundness`,
`strokeWidth`, `fillStyle`, `roughness`, `fontSize`, and
`strokeStyle` — customization can never alter:

- Raster images, imported `.excalidraw` shapes, local file references
- Internal page-link targets (`link`)
- Text content
- Position (`x`/`y`), size (`width`/`height`), `points`
- Arrow bindings (`startBinding`/`endBinding`), `containerId`,
  `boundElements`
- Group relationships (`groupIds`)
- Element `id`s

`applyCustomization.test.ts` verifies several of these explicitly by
before/after comparison (position, bindings, ids, text content), not
just by code inspection.

`viewBackgroundColor` (the canvas background) is only ever set for
the "Entire whiteboard" scope — a scoped restyle never repaints the
whole canvas.

## Apply and Reset are each one action, one undo step

Both "Apply" and "Reset template styling" commit through a single
`ExcalidrawImperativeAPI.updateScene()` call
(`WhiteboardEditorView.tsx`'s `commitCustomization()`) with
`captureUpdate: CaptureUpdateAction.IMMEDIATELY`, so however many
elements were restyled, one <kbd>Cmd+Z</kbd> reverts all of them at
once.

**A real bug was found and fixed here, not just tested for.**
`applyCustomization`/`resetTemplateStyling` return plain spread
copies of restyled elements — deliberately, so those modules stay
free of any Excalidraw import and are testable with plain objects in
Vitest (matching this codebase's existing lazy-loading discipline for
Excalidraw). But a plain spread copy keeps the original element's
`version`/`versionNonce`/`updated` fields unchanged, and Excalidraw's
own undo history diffs elements by those fields — not by object
identity or by comparing style values. The visual restyle still
applied (since `updateScene` sets the element list directly), but the
history entry had nothing real to revert to: pressing Cmd+Z emptied
the undo stack without changing anything on screen. This was caught
by a real end-to-end Playwright test
(`e2e/whiteboardCustomization.spec.ts`, "Apply is one undo step"),
not a unit test — the pure-logic unit tests all passed throughout,
since they never touch Excalidraw's own history module. Fixed at the
integration boundary in `commitCustomization()`: every element whose
reference changed (i.e. was actually restyled) is passed through
Excalidraw's own exported `bumpVersion()` helper before the
`updateScene()` call, so untouched elements stay byte-identical while
changed ones are properly versioned for history. The same latent bug
existed in the pre-existing "Link to page" flow
(`handleSelectPageForLink`) and was fixed identically.

"Reset template styling" for the two broad scopes
(template/whole-scene) is gated behind a `ConfirmationDialog`; the
"Selected elements only" scope (already an explicit, bounded choice)
resets immediately.

## Empty state

A whiteboard with zero tagged elements (e.g. a blank canvas, or a
scene built entirely from untagged/imported content) shows an empty
state in the panel instead of the preset/scope controls, and the
Apply button never renders.

## Testing

- `src/lib/whiteboard/__tests__/templateMetadata.test.ts` (11 tests)
  — tagging round-trip and 7 safety/validation tests for malformed
  input.
- `src/lib/whiteboard/__tests__/customizationPresets.test.ts` (11
  tests) — preset identity, hex validity, WCAG contrast across all 10
  families.
- `src/lib/whiteboard/__tests__/applyCustomization.test.ts` (13
  tests) — scope filtering, untagged-element immunity, position/
  binding/id preservation, text-content preservation, input
  immutability, reset round-trip and idempotence.
- `e2e/whiteboardCustomization.spec.ts` (6 tests, real WebKit browser)
  — panel contents, a real recolor verified via `.excalidraw` export
  parsing, Reset-with-confirmation round-trip, the one-undo-step
  history behavior described above, the empty state, and a
  no-external-network-request check.

## Known limitations

- No live/drag preview — Apply/Reset are each a single explicit
  action, not a "preview as you adjust a slider" experience. This is
  deliberate (see "Apply and Reset are each one action" above); a
  future phase could add a preview without changing the underlying
  apply/reset engine.
- Presets are curated and fixed; there is no arbitrary custom-palette
  editor in this phase.
