# NexaNote Whiteboard Quality Audit

A real, code-level and visual audit of the whiteboard feature as it
stood at the start of the "NEXANOTE WHITEBOARD QUALITY OVERHAUL"
directive (HEAD `424fa66`), before any change in this session. Written
by reading the actual template source
(`src/lib/whiteboard/templates.ts`), the actual picker component
(`TemplatePickerDialog.tsx`), and by rendering real templates in the
running app. This is not a design mockup exercise — every finding
below points at a specific file/line or a specific rendered screen.

## Method

- Read `src/lib/whiteboard/templates.ts` in full (601 lines, all 20
  templates) and `TemplatePickerDialog.tsx` in full.
- Launched the dev app, opened the template picker, created a
  whiteboard from several templates (Kanban, SWOT, Mind Map, Business
  Model Canvas, Customer Persona), and visually inspected the
  rendered canvas in both light and dark theme.
- Exported a template as PNG and inspected the result.

## Finding 1 — The template picker has no visual preview at all

`TemplatePickerDialog.tsx:96-113` renders every template (built-in and
user) as a plain text list item: bold title, one line of description,
one line of category — no thumbnail, no color swatch, no scene
preview of any kind. A user cannot see what a template *looks like*
before creating a whiteboard from it. This is more severe than "poor
thumbnail quality" — there is currently no thumbnail in the picker at
all. (Whiteboards *do* get a real rendered PNG thumbnail once opened
and drawn on — see `WHITEBOARD_ARCHITECTURE.md` "Thumbnails" — but
that mechanism has never been applied to the static template gallery,
which has no live scene to render from until Phase 9 of this
directive.)

## Finding 2 — Every template reuses four raw helper functions with no design system

`rect`/`ellipse`/`diamond`/`label`/`arrow` (`templates.ts:40-88`) are
the *entire* vocabulary every template is built from. There is no
concept of a "card" (title + body + accent), no badge, no section
container distinct from a plain colored rectangle, no consistent
typographic scale (font sizes are picked ad hoc per call — 28, 22, 20,
18, 16 all appear with no documented meaning), and no shared spacing
rhythm (column gaps range from 16px to 340px across templates with no
stated rule). Every template hand-picks colors from a small,
undocumented palette of raw hex values (`#ffc9c9`, `#b2f2bb`,
`#a5d8ff`, `#ffec99`, `#d0bfff`, `#e9ecef`, `#eef2ff`, `#ffffff`) —
there is no named color family, no guaranteed light/dark-theme-safe
pairing, and no enforced text-on-background contrast.

## Finding 3 — Placeholder content instead of real starting example content

Concrete examples of unfinished-feeling content:

- `mindMap()`: branch labels are literally `"Idea 1"`, `"Idea 2"`,
  `"Idea 3"`, `"Idea 4"` (`templates.ts:206`) — no real example
  topic.
- `goalPlanning()`: `"Sub-goal 1"`, `"Sub-goal 2"`, `"Sub-goal 3"`
  (`templates.ts:411-413`) — same pattern.
- `studyPlan()`: `"Subject 1"`–`"Subject 4"` (`templates.ts:436-439`).
- `kanbanBoard()`/`retroBoard()`/`productPlanning()`: every "card" is
  a plain white empty rectangle with no text at all
  (`templates.ts:136`, `178`, `466`) — the user opens the template to
  three empty boxes, not an example of what a filled-in card looks
  like.
- `customerPersona()`: `"Name, age, role"` as literal placeholder text
  (`templates.ts:565`) rather than a real example persona.

A template that opens to mostly-empty boxes and single-word
placeholders reads as an unfinished demo, not a usable starting point
— exactly the user's own complaint ("Templates do not feel
presentation-ready").

## Finding 4 — No visual hierarchy beyond a single title line

Every template has exactly one large title label (`fontSize: 28`) and
then drops straight to section/column titles (`fontSize: 16-22`) with
no intermediate level — no subtitle explaining what the template is
for, no usage hint, no distinction between a "card title" and a "card
body" (`kanbanBoard`'s cards have no text at all, so this distinction
has literally never been exercised). `TemplateElementInput` itself
(`templates.ts:25-38`) has no font-weight concept — every label is
visually the same weight, so "hierarchy" only exists as differences in
`fontSize`, picked per call-site rather than from a defined scale.

## Finding 5 — Weak/arbitrary connector styling

`arrow()` (`templates.ts:78-88`) produces a single straight-line arrow
with one hardcoded stroke color (`#1e1e1e`) and no way to express
"decision branch" vs. "sequence flow" vs. "dependency" — every
connector in every template (flowchart branches, org-chart reporting
lines, decision-tree Yes/No branches, mind-map branches) looks
identical regardless of semantic meaning. `flowchartStarter()` has no
legend explaining shape meaning (rectangle = process, diamond =
decision, ellipse = start/end) despite mixing all three shape types.

## Finding 6 — Uneven spacing and balance within templates

- `businessModelCanvas()` packs 9 blocks with only 12px internal label
  padding (`templates.ts:310`) against a title font size of only 16 —
  the least breathing room of any template, on the single
  most information-dense one.
- `weeklyPlanning()`'s seven day-columns are 150px wide with only a
  single header label — nearly the entire 420px-tall column is empty
  (`templates.ts:397`), reading as unfinished rather than intentional
  whitespace.
- `mindMap()`'s four branches sit at wildly different distances from
  the center (`templates.ts:191-196`: offsets from `[-360,-160]` to
  `[200,180]`) with no consistent radius, producing a visually
  unbalanced layout.

## Finding 7 — No template-level customization

There is no way to change a template's color family, spacing density,
or corner/connector style either before or after creating a whiteboard
from it — every stylistic decision is frozen into the static
`scene_json` at authoring time. A user who likes the Kanban layout but
wants it in a different color scheme must manually re-select every
element's color in Excalidraw's own per-element panel, one element at
a time.

## Finding 8 — Export and dark theme are visually unaffected but expose the same weaknesses

PNG/SVG export (`whiteboardExportImport.ts`) and dark-theme rendering
both work correctly at the mechanical level (already covered by
existing Playwright tests) — but because the templates' own weaknesses
(empty cards, placeholder text, weak hierarchy) are baked into
`scene_json` itself, every export and every theme inherits the same
visual problems. This is a template-content problem, not an
export-pipeline or theme-integration bug.

## What Is Not Broken

To be precise about scope: the *mechanics* audited as "Expected
current whiteboard capabilities" in the directive are all real and
working — autosave, trash/restore, export/import, local images, page
links, thumbnails (for opened whiteboards), user-saved templates
(save/edit/duplicate/delete/import/export), search, categories, and
theme integration. Nothing in this audit found a functional bug in any
of those; every finding above is about visual/content quality of the
*static templates themselves* and the *picker's lack of a preview*,
matching the directive's own explicit framing ("the application is
technically strong... this session is about visual quality... not
about adding more raw template count").

## Priority for This Session

Given the findings above, the highest-leverage next steps are:

1. A real design-token system (Finding 2) so every subsequent template
   redesign draws from one consistent typographic scale, spacing
   rhythm, and theme-safe color palette instead of ad hoc values.
2. A template-construction component library (cards, sections,
   connectors with semantic presets) built on those tokens, so
   redesigning all 20 templates is fast, consistent, and testable
   rather than 20 independent hand-tuned layouts.
3. Redesigning the 20 templates with real example content (Finding 3),
   consistent hierarchy (Finding 4), and balanced spacing (Finding 6).
4. A visual preview in the template picker (Finding 1) — without this,
   even a much better-designed template is still invisible until
   after creation.

These map directly to Phases 2, 3, 4, and 9 of the directive's own
execution order.
