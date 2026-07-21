# NexaNote Blank Whiteboard Onboarding (Phase 10)

A lightweight starter surface shown on a genuinely blank whiteboard,
helping a user begin immediately without a tutorial or a blocking
dialog. See [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)
for how the whiteboard editor itself works, and
[WHITEBOARD_TEMPLATE_GALLERY.md](WHITEBOARD_TEMPLATE_GALLERY.md) /
[WHITEBOARD_COMPONENTS.md](WHITEBOARD_COMPONENTS.md) for the two
biggest flows this feature reuses rather than reimplements.

## Blank-scene definition (`src/lib/whiteboard/blankWhiteboard.ts`)

```ts
export function isMeaningfullyBlankWhiteboard(elements: readonly { isDeleted?: boolean }[]): boolean {
  return elements.every((element) => element.isDeleted === true);
}
```

Type-agnostic by design: every Excalidraw element type this app ever
creates (text, shape, arrow, line, free draw, image, frame, a
page-link-carrying shape, a component-library element, a template
element, a connector label, a decision-branch node/arrow, a sticky
note) is a real, visible element, so "zero live (non-deleted)
elements" is a complete definition without enumerating types. A board
whose only elements are soft-deleted is still blank.

## Loading-safe visibility

Onboarding is gated on **two** independent conditions in
`WhiteboardEditorView.tsx`, both required:

```tsx
{state.status === "ready" && isBlank && !onboardingDismissed && <WhiteboardOnboarding ... />}
```

`state.status` only becomes `"ready"` after the whiteboard row,
`whiteboard_files`, and the parsed initial scene have all resolved
(the same gate that already governs when `WhiteboardCanvas` itself
mounts) — onboarding can never flash before an existing board's real
content has loaded, because `isBlank` is computed from that same
resolved data, not a default. `isBlank` starts `true` only as a React
default that is never rendered before `"ready"`.

A template-created or user-template-created board is never blank at
creation (every template inserts real elements), so it's excluded
automatically — no special-casing needed. An imported non-empty scene
is excluded the same way.

## Starter actions and the real flow each one reuses

| Action | Reuses |
|---|---|
| Start from template | The full Phase 9 `TemplatePickerDialog` gallery — opened directly from the editor (a new capability; previously only reachable from the Whiteboards home screen). Applies the chosen template's scene onto the *current* blank board via Excalidraw's own `loadFromBlob` (the same defensive parse `sceneThumbnail.ts` and `.excalidraw` import already use) — never a second whiteboard row. |
| Add sticky note | `createSticky()` (`templateComponents.ts`) — the same builder every sticky-shaped template element uses. |
| Add text | `createText()` (`templateComponents.ts`) + `estimateTextSize()` for correct sizing. |
| Add diagram node | `createProcessStep()` (`templateComponents.ts`) — the same rectangle+bound-text+numbered-badge builder Phase 7 components and templates use. |
| Add image | Excalidraw's own native image tool, activated via `api.setActiveTool({ type: "image" })` — the exact same file-picker flow the toolbar/paste/drop already trigger. No second file picker. |
| Add page link | The existing `PageLinkPickerDialog` for page selection, combined with `createCard()` for the new element and the existing `makePageLink()` URI scheme — necessary because, unlike the toolbar's "Link selection to page," a blank board has no pre-existing selection to attach a link to. |
| Open component library | The exact same `WhiteboardComponentBrowser` + `handleInsertComponent` the toolbar's "Components" button already opens. |
| View keyboard shortcuts | New (`WhiteboardShortcutsDialog.tsx`) — no reusable shortcuts UI existed before this phase. Lists only real, already-implemented shortcuts (Excalidraw's own defaults, plus Phase 12's real presentation-mode shortcuts once that phase landed); nothing unimplemented (e.g. a laser pointer, presenter notes, any export shortcut) is listed. |

## Viewport-aware insertion and collision policy

Every onboarding insertion (sticky, text, diagram node, page-link
card) goes through one shared helper,
`insertOnboardingElements()` in `WhiteboardEditorView.tsx`, which
mirrors `handleInsertComponent`'s already-established pattern exactly:

1. `viewportCoordsToSceneCoords()` (Excalidraw's own export) converts
   the current viewport center to scene coordinates against the live
   `AppState` — correct regardless of pan/zoom, never a fixed `0,0`.
2. `computeComponentInsertPosition()` (`whiteboardComponents.ts`,
   already used by component insertion) applies a small, deterministic,
   cycling diagonal offset per insertion — defensive collision
   handling for the race where content appears between opening the
   whiteboard and clicking a starter action, without an unbounded
   search and without moving any existing element.
3. `restoreElements()` normalizes the freshly-built plain objects
   (finite `version`/`versionNonce`/etc.) — the same normalization
   every other scene-construction path in this app relies on.
4. One `api.updateScene({ ..., captureUpdate: CaptureUpdateAction.IMMEDIATELY })`
   call commits the whole insertion (a compound sticky is
   shape+bound-text; a diagram node is shape+text+badge+badge-text) as
   **one** undo step, and sets `selectedElementIds` to the primary
   element so it's immediately selectable.

"Add page link"'s `postProcess` hook runs after `restoreElements()`
but before the same single commit, attaching `.link` to the
newly-restored card — so linking still costs one undo step, not two.

## Manual-edit detection (not just starter-button callbacks)

`WhiteboardCanvas` gained a new `onElementsChange` prop — the live
element array from Excalidraw's own `onChange`, deliberately cheap
(no `serializeAsJSON` call, unlike the sibling `onSceneChange` used
for autosave). `WhiteboardEditorView` recomputes `isBlank` from it on
every scene change:

```tsx
onElementsChange={(elements) => setIsBlank(isMeaningfullyBlankWhiteboard(elements))}
```

Because every insertion path in this app — starter actions, manual
drawing, paste, drop, component insertion, template application,
`.excalidraw` import — ultimately calls Excalidraw's own
`api.updateScene`/native interaction, all of them funnel through this
same `onChange` → `onElementsChange` path. Onboarding disappearing is
therefore a property of **the scene actually containing content**, not
a list of button handlers to keep in sync.

## Dismissal: no scene write, no revision, no thumbnail regeneration

`handleDismissOnboarding()` calls exactly one function,
`dismissOnboardingForWhiteboard(whiteboardId)`
(`src/lib/whiteboard/onboardingDismissal.ts`), and one `setState` —
nothing else. It never touches `apiRef`, never calls `updateScene`,
never calls `notifyChange`. Concretely, dismissal:

- Does not change `scene_json` (the exported `.excalidraw` scene is
  byte-for-byte identical before and after — asserted directly in
  `e2e/whiteboardOnboarding.spec.ts`).
- Does not touch `updated_at` (no repository write occurs at all).
- Never creates a revision (`createAutomaticRevisionIfDue` is only
  ever reached from inside `useWhiteboardAutosave`'s `doSave`, which
  dismissal never calls).
- Never regenerates the thumbnail (`generateAndSaveThumbnail` is only
  called from "Back to Whiteboards" and unmount, unrelated to
  dismissal).

### Persistence model

Plain `localStorage`, the same lightweight pattern
`recentComponents.ts`/`recentTemplates.ts` already use for other
UI-only whiteboard-editor preferences — deliberately **not** the
global `workspacePreferencesStore` (a single fixed-field JSON blob
with no per-entity keying — see that module's own doc comment; adding
an unbounded per-whiteboard-id map to it would be a structural
mismatch with its documented "local device-only settings" scope) and
deliberately **not** a database column or a hidden/visible scene
element. Bounded like a FIFO cache (300 entries, oldest evicted first)
rather than reconciled against the live whiteboard id set on every
read — a stale entry for a deleted whiteboard is harmless (just an id
string nothing looks up again) and there is no cheap way to enumerate
"every whiteboard id that still exists" from this module without a
repository round trip on every dismissal check.

## Reappearance rules

Onboarding **appears** on: a newly created blank whiteboard; any
existing genuinely blank whiteboard not previously dismissed (across
reloads, since dismissal persists).

Onboarding **never appears** on: a template-created or
user-template-created board (never blank at creation); an imported
non-empty board; during loading; after explicit dismissal (persisted);
in the embedded whiteboard block's read-only preview or template
preview/thumbnail rendering (`WhiteboardOnboarding` is only ever
mounted from `WhiteboardEditorView`, which those contexts don't use);
and there is no presentation mode or export-rendering path yet for it
to interfere with.

If a user adds content and later deletes everything, and had **not**
previously dismissed onboarding, it reappears (the board is
`isMeaningfullyBlankWhiteboard` again) — this matches "help an
actually-empty board," not a one-time tutorial. If the user **had**
already dismissed it once, that dismissal is still honored (dismissal
is keyed by whiteboard id, not by "currently has zero elements"), so a
user who intentionally cleared a board is never re-nagged.

## Dialog layering

Onboarding itself is not a dialog — no focus trap, no Escape handler,
no backdrop. It is a normal (non-`position:absolute`) flow element
directly above the canvas, not an overlay on top of it (see "A real
bug found and fixed" below for why). Every dialog it can open (the
template gallery, its preview, the component browser, the page-link
picker, the shortcuts dialog) is one of the app's existing
`SidePanel`/`ConfirmationDialog`-pattern dialogs and follows their
existing Escape/focus-trap/focus-return contract unchanged — including
the template preview's capture-phase Escape interception (Phase 9)
that keeps a stacked preview-over-gallery Escape from closing both
layers at once.

## Accessibility

`role="region"` labeled "Whiteboard starter" with a real (visually
compact but not `display:none`) `<h2>`; every action is a `<button>`
with a full visible+accessible text label (no icon-only unlabeled
control other than the small "×" dismiss, which carries `aria-label`).
Standard tab order (no custom `tabindex`). The shortcuts dialog reuses
`SidePanel`'s existing focus-trap/Escape/focus-return contract.

## A real bug found and fixed while building this

The first implementation rendered the starter surface as an
`absolute`, `pointer-events-auto` overlay floating over the canvas
(first centered, then top-strip, then top-right-anchored). Every
variant reliably intercepted clicks meant for Excalidraw's own
always-on-top-center tool selector (rectangle/arrow/text/etc.) or the
canvas area itself — a real, reproducible regression caught by
`e2e/whiteboardLayoutTools.spec.ts` (drawing two rectangles on a fresh
blank whiteboard silently failed, because the "Rectangle" tool radio
sat directly underneath the overlay in z-order). No amount of pixel
budget tuning made this reliably safe, because Excalidraw's own
toolbar geometry is not something this app controls or can assume
stable. The fix was structural, not cosmetic: render the starter
surface as a normal, non-overlapping flow element (a second, shorter
header row above the canvas) instead of an overlay — making the whole
class of interception impossible by construction, not just unlikely.

## Known limitations

- Onboarding dismissal is a `localStorage` key, not a durable,
  cross-device database value — clearing browser/app storage resets
  it. Consistent with every other lightweight whiteboard-editor
  UI-only preference in this codebase (recently used components,
  recently used templates).
- "Add text" inserts concise starter text and selects it, rather than
  entering Excalidraw's live text-edit mode immediately — this
  version of the Excalidraw imperative API has no public, reliable way
  to programmatically enter text-edit mode on a specific element id
  (it's normally triggered by a real double-click/Enter interaction).
  Documented honestly rather than attempting an unstable workaround.
- The starter action grid does not include Presentation Mode or any
  export action — onboarding is specifically about starting content
  on a blank board, not the full toolbar; export (Phase 11) and
  presentation (Phase 12) are reachable from the main toolbar once a
  board has content, and the shortcuts dialog lists their real
  shortcuts once implemented, not before (the directive both phases
  were built under explicitly says not to advertise unimplemented
  functionality).
