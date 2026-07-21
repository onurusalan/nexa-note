# Whiteboard Presentation Mode (Phase 12)

Presents the *real* whiteboard scene — real Excalidraw frames as
slides, or the whole canvas as one slide when there are no frames —
navigating the same live viewport a user already edits in, never a
second editor, a static image sequence, or an overlay hack. Entirely
local: no network, no new Tauri capability, no scene mutation.

## Entry point

A "Present whiteboard" toolbar button in the full whiteboard editor
(`WhiteboardEditorView.tsx`, next to Export options), disabled with an
explanatory label when the board is genuinely blank (reuses
`isMeaningfullyBlankWhiteboard`, the same predicate Phase 10's
onboarding already relies on). Deliberately absent from embedded
whiteboard blocks, template previews, and every thumbnail
renderer — none of those surfaces render this toolbar, so no extra
guard was needed to keep presentation out of them.

## Slide model

`src/lib/whiteboard/presentationPlan.ts` (Excalidraw-free — see
"Lazy loading" below):

- **Eligible frame**: `type === "frame"` exactly (not `"magicframe"` —
  this app has no AI frame feature; `aiEnabled` is never set on
  `<Excalidraw>`), non-deleted, finite, positive `width`/`height`.
  Classified purely by the element's own declared type, never by
  visual appearance.
- **Frameless fallback**: a nonempty board with zero eligible frames
  becomes one `fullCanvas` slide, covering every visible element.
- **Optional overview slide**: when 2+ frame slides exist, an
  `overview` slide (the whole scene) is recommended on by default and
  always sorts first when enabled.
- **Empty board**: zero content → an empty plan; the toolbar button is
  disabled before this ever needs to render.

A frame's own `x`/`y`/`width`/`height` are already exact — unlike
export's dimension *estimate* (`whiteboardExportGeometry.ts`, which
has to approximate over arbitrary element sets), no bounds engine is
needed for slide geometry itself.

### Default ordering

`buildDefaultFrameOrder` groups frames into visual rows (each frame's
top-`y` compared to its row's anchor within a tolerance — half the
median frame height, clamped to `[24, 240]px`), sorts rows top to
bottom, sorts each row left to right, and breaks any remaining tie by
stable frame id. Deterministic regardless of scene array order,
creation time, or the current viewport. 24 unit tests in
`presentationPlan.test.ts` cover rows, columns, grids, uneven rows,
slight/large vertical offsets, overlaps, identical coordinates, and
tie-breaking.

### Custom order

`resolveFrameOrder(defaultOrder, customOrder)` reconciles a saved
order against the frames that actually exist right now: stale ids
(deleted/invalid frames) and duplicates are dropped, and any frame not
mentioned in the saved order (added since it was saved) is appended at
the end in default-order position. Never loses a whole custom order
just because one frame changed.

### Titles

A frame's own `name` when set and non-blank; otherwise `Slide 1`,
`Slide 2`, … (1-based, in final order) — never the frame's element id
or a UUID.

## Reordering — no drag-and-drop dependency

The setup panel (`PresentationSetupPanel.tsx`) reorders frame slides
via keyboard-accessible Move up/Move down buttons only. This app has
no `dnd-kit` (or equivalent) dependency today, and adding one for a
single reorderable list wasn't proportionate — buttons are fully
keyboard-accessible on their own and need no fallback, unlike
drag-and-drop (which the directive itself required a non-DnD
alternative for regardless).

## Preferences — never scene data

`src/lib/whiteboard/presentationPreferences.ts` — plain
`localStorage`, the same lightweight pattern
`onboardingDismissal.ts`/`recentComponents.ts` already use. Per
whiteboard: overview toggle, transition mode, custom frame order, last
chosen start frame. Schema-validated on read (a corrupt entry falls
back to defaults, never throws); bounded to 200 entries, oldest
evicted by `updatedAt`. `sanitizePresentationPreferences` reconciles a
stored order/start-frame against the frame ids that actually exist
before every plan rebuild.

**Never**: touches `scene_json`, triggers autosave, creates a
revision, or regenerates the home-screen thumbnail. Verified in
`whiteboardPresentation.spec.ts`'s "setup panel changes... write no
scene mutation" test (toggle overview, reorder, cancel — scene export
byte-identical before/after) and confirmed structurally: `useEffect`
handlers that write preferences call only
`writePresentationPreferences`, never anything in `RepositoryContext`.

## Thumbnails

`presentationThumbnail.ts` + `presentationThumbnailCache.ts` reuse the
Phase 9/11 static renderer (`renderWhiteboardThumbnail`, itself
`exportToBlob`-based) and the Phase 11 structural selection resolver
(`resolveExportSelection`) — never a live second Excalidraw editor, never
a new rendering path. A frame slide's thumbnail is exactly "export a
selection of one frame" with the frame's own id as the sole selected
id, which already pulls in the frame's contained elements, their bound
labels, and group members via the same policy Phase 11 established.
Overview/full-canvas slides thumbnail the whole visible scene.

Session-only in-memory cache (never persisted — built-in/user content
only changes via real edits, which happen in the same session that
would need a fresh thumbnail anyway), keyed on whiteboard id + a cheap
`id:versionNonce` element fingerprint + slide identity + background
mode + renderer version, deduplicating concurrent requests for the
same key into one shared promise. Bounded to 3 concurrent renders (a
small in-module semaphore, not a queueing library) so opening setup on
a many-frame board doesn't fire every `exportToBlob` call at once. A
failed or still-loading thumbnail falls back to a neutral placeholder
icon, never a broken image, and never blocks the rest of the panel or
presentation start.

## Viewport navigation — the real Excalidraw viewport, never a static image

`presentationViewport.ts` wraps Excalidraw's own public, documented
`zoomToFitBounds`/`getCommonBounds` (both real exports of
`@excalidraw/excalidraw`) rather than reimplementing fit-to-viewport
math — the same "don't build a second geometry engine when the real
one already solves it" principle Phase 11 established for export
bounds. A frame slide's bounds are the frame's own declared
coordinates; a frameless/overview slide's bounds come from
`getCommonBounds` over the frozen element snapshot. A small HUD safe
area (`{bottom: 64}` when the HUD is visible) is passed as
`canvasOffsets` so slide content never renders under the controls.
Zoom is clamped to `[0.02, 4]` and content gets ~8% breathing margin
(`viewportZoomFactor: 0.92`).

Every viewport commit uses `api.updateScene({appState: {...},
captureUpdate: CaptureUpdateAction.NEVER})` — appState only, never
`elements`, and never capturable by Excalidraw's own undo/redo stack.

### Transitions

`instant` (single commit) or `smooth` (linear `scrollX`/`scrollY`/zoom
interpolation over a fixed ~260ms via `requestAnimationFrame`).
`prefers-reduced-motion` forces every mode to instant
(`resolveTransitionDurationMs`, unit-tested). Rapid navigation safety:
each `goToSlideIndex` call issues a new monotonic request token,
cancels any in-flight animation frame, and every async continuation
(including the dynamic-import boundary) re-checks the token before
committing — a stale, superseded request can never overwrite a newer
one, and slide index is always clamped to `[0, slideCount - 1]`.

## Read-only guarantee

Presentation reuses Excalidraw's own real `viewModeEnabled` prop on
the *same* mounted `<Excalidraw>` instance — never an overlay,
`pointer-events: none`, or a second editor. This is the mechanism
Excalidraw itself ships specifically for read-only viewing, and it
blocks editing at the source (draw/move/resize/delete/type/paste/…),
not just by hiding NexaNote's own toolbar. Verified end-to-end: while
presenting, `e2e/whiteboardPresentation.spec.ts` attempts Delete,
Backspace, Undo (`Meta+z`), and a real mouse drag over the canvas, then
exits and diffs the exported scene byte-for-byte against a
pre-presentation baseline.

`viewModeEnabled` is a controlled prop driven by `WhiteboardEditorView`
(`activePresentation !== null`), restored to whatever it was before
presenting on exit (today always `false` — no other NexaNote feature
sets it yet, but the restore path reads a captured "was it already
read-only" ref rather than hardcoding `false`, so a future read-only
mode composes correctly without this code needing to change).

**A real, non-obvious constraint found by testing, not assumed**:
Excalidraw silently ignores any attempt to populate
`appState.selectedElementIds` via `updateScene` *while*
`viewModeEnabled` is still `true` (it accepts clearing to `{}`, but not
setting real ids). Scroll/zoom/tool restore fine in that state; only
selection is affected. Since `viewModeEnabled` only flips back to
`false` once `WhiteboardEditorView` re-renders with `activePresentation
= null`, `WhiteboardPresentation` hands the filtered selection to
restore back to its `onExit` callback instead of applying it directly;
`WhiteboardEditorView` applies it from a `useEffect` keyed on
`activePresentation` — which is guaranteed to run only after that
render has committed, and after `WhiteboardCanvas`/`Excalidraw`'s own
effects for the same commit (React flushes a child's effects before
its parent's), so Excalidraw is genuinely out of view mode by the time
the real selection is set. Also defensively filters stale/deleted
element ids before restoring, though presentation itself can never
delete anything.

**Also found by testing**: an unhandled `Backspace` keypress with focus
outside an editable element falls through to the *browser's* own
"navigate back" behavior in WebKit, which would tear down the whole
presentation session (and the editor underneath it) — not merely fail
to edit. The presentation keydown handler explicitly intercepts and
`preventDefault()`s `Delete`/`Backspace` for this reason, purely
defensively (editing is already blocked by view mode either way).

## Keyboard shortcuts (presentation only, capture-phase, focus-guarded)

| Action | Keys |
|---|---|
| Next slide | → / ↓ / Page Down / Space |
| Previous slide | ← / ↑ / Page Up / Shift+Space |
| First / last slide | Home / End |
| Toggle fullscreen | F |
| Show/hide controls | H |
| Slide navigator | G |
| Exit (or close navigator first) | Escape |

Registered via `document.addEventListener("keydown", handler, true)`
(capture phase, so it wins over Excalidraw's own bubble-phase
handling) only while a presentation is mounted, and ignored whenever
`event.target` is inside an `input`/`textarea`/`select`/
`[contenteditable]`. Listed in `WhiteboardShortcutsDialog.tsx` under a
"Presentation" section — only shortcuts genuinely implemented, per
this app's existing rule (a laser pointer, presenter notes, and
similar were explicitly out of scope for this phase and are not
listed).

## HUD and slide navigator

A compact, always-or-toggleable bottom bar: Previous/Next, slide
title + `N / total` counter, slide navigator toggle, fullscreen
toggle, Exit. `H` hides/shows it (state, not unmounting listeners);
hiding it also removes its reserved viewport safe-area on the next
navigation. The navigator is a compact thumbnail strip (reuses the
same cached thumbnails) that can be opened without leaving the
presentation and closed independently via `Escape` or a click.

## Escape layering

Strict topmost-first handling, matching the precedent NexaNote already
established for other stacked-Escape bugs: navigator open → first
`Escape` closes only the navigator (`stopPropagation`+
`preventDefault`, presentation stays active); navigator closed →
`Escape` exits presentation. A real, unstubbed
`fullscreenchange` listener updates fullscreen state without ever
exiting presentation itself — browser/OS-driven fullscreen exit is
never conflated with "the user wants to stop presenting." One
keypress never closes two layers at once; covered directly in
`whiteboardPresentation.spec.ts`.

## Fullscreen

Standard DOM Fullscreen API (`containerRef.current.requestFullscreen()`
on the *shared* wrapper that contains both the live canvas and the
presentation overlay — never the overlay alone, which would fullscreen
an empty frame around real content). Ownership is tracked explicitly
(`fullscreenOwnedRef`): presentation only ever calls
`document.exitFullscreen()` for fullscreen *it* entered; a
pre-existing or externally-entered fullscreen is left alone on both
entry and exit. Rejected/unsupported requests (caught, and also
gated on `document.fullscreenEnabled`) fall back to continuing in a
normal, focused in-window session — fullscreen is never required for
presentation to work. No new Tauri capability.

## Session snapshot and restoration

On mount, `WhiteboardPresentation` captures (in memory only —
discarded on exit, never written anywhere):

- `scrollX`/`scrollY`/`zoom` and `activeTool`, read fresh from the live
  `AppState` at the moment presenting starts.
- The pre-presentation **selection**, captured from
  `WhiteboardEditorView`'s reactively-tracked `selectedElementIdsRef`
  (updated on every `onSelectionChange`) at the moment "Present
  whiteboard" was *clicked* — never a fresh `api.getAppState()` read
  taken later, for the same reason `WhiteboardCanvas.tsx`'s own
  `onSelectionChange` doc comment already explains: a click on a DOM
  button outside the canvas can itself perturb Excalidraw's live
  selection state before a later read would see the original value.

On exit: stops any in-flight transition, closes the navigator, leaves
only owned fullscreen, restores scroll/zoom/tool immediately and
selection one render later (see above), returns focus, and clears the
snapshot. Handles the Exit button, Escape, and the presentation
container unmounting for any other reason (route change, whiteboard
switch) via the same `mountedRef`-guarded async exit path — no
`setState` after unmount, no dangling `fullscreenchange`/`resize`/
keyboard listeners.

## Zero scene mutation

Every `updateScene` call presentation makes is `appState`-only with
`captureUpdate: CaptureUpdateAction.NEVER` — never touches `elements`,
never enters undo/redo history, never triggers `WhiteboardCanvas`'s
`onSceneChange` → autosave path in a way that writes anything (verified
by reading `serializeAsJSON`'s own "database" `AppState` field list:
`scrollX`/`scrollY`/`zoom`/`selectedElementIds`/`activeTool`/
`viewModeEnabled` all have `server: false`, so none of them are even
*included* in the serialized JSON the autosave hook hashes — a
viewport-only change can't possibly produce a different hash than the
last real save, so `useWhiteboardAutosave` never calls
`saveWhiteboardScene` for it). `e2e/whiteboardPresentation.spec.ts`
verifies this end-to-end (byte-identical scene export before entering,
after attempted edits mid-presentation, and after exit) rather than
trusting this reasoning alone.

## Lazy loading

Same split as export (Phase 11): `presentationPlan.ts` and
`presentationPreferences.ts` are Excalidraw-free and statically
imported into `PresentationSetupPanel.tsx`/`WhiteboardEditorView.tsx`
(both eagerly reachable from `AppRoutes.tsx`).
`presentationViewport.ts`, `presentationThumbnail.ts`, and
`presentationThumbnailCache.ts` import `@excalidraw/excalidraw`
(transitively or directly) and are only ever reached via a dynamic
`await import(...)` from inside a handler — never a static top-level
import from an eager file. `WhiteboardPresentation.tsx` itself is
statically imported into `WhiteboardEditorView.tsx` but stays
Excalidraw-free at its own top level (type-only imports for
`ExcalidrawImperativeAPI`/`AppState`/element types, erased at compile
time — the same pattern `WhiteboardExportDialog.tsx` already uses for
`ExportResult`).

## Testing

`presentationPlan.test.ts` (44 tests), `presentationPreferences.test.ts`
(13), `presentationViewportMath.test.ts` (13) — Vitest, all
Excalidraw-free by construction. `presentationViewport.ts` itself has
no direct unit tests: importing `@excalidraw/excalidraw` in a Vitest
test file fails to resolve under this repo's Node-ESM module
resolution (a `roughjs` subpath-extension mismatch inside the
package's own bundle) — the same reason no other whiteboard test file
in this codebase imports that package directly. Its Excalidraw-facing
behavior (real `zoomToFitBounds` fit-to-viewport correctness) is
validated by Playwright instead, exactly the split
`whiteboardExport.ts`/`whiteboardExportGeometry.ts` already
established.

`e2e/whiteboardPresentation.spec.ts` (11 tests): an empty board
disables Present; frameless single-slide presentation including
hidden toolbar, attempted edits, and exact scene restoration; a
synthetic three-frame scene (imported via `.excalidraw` file, the same
mechanism `e2e/whiteboards.spec.ts`'s own import test uses) covering
default order, the overview slide, real (non-fallback) thumbnails,
reordering with persistence, and full keyboard/HUD navigation
including boundary clamping; Escape layering; fullscreen
toggling without crashing regardless of environment support; scroll/
tool and selection restoration; resize refitting the current slide
without changing it; preference write-safety; and a no-external-
network audit. Text content in the synthetic fixture deliberately uses
`FONT_FAMILY_NORMAL` (2), not Excalidraw's default hand-drawn Virgil
(1) — the same choice built-in templates already make, since Virgil
can trigger an offline-unsafe fallback-font fetch on first render (see
`designTokens.ts`).

Per docs/SESSION_HANDOFF.md, this repository has a documented,
pre-existing, non-deterministic Excalidraw Store timing race that can
rarely surface on an undo *immediately* following a programmatic
`updateScene` commit. Presentation mode never calls undo and every
`updateScene` it issues is `captureUpdate: CaptureUpdateAction.NEVER`
— so it does not exercise that pattern, and Phase 12 does not modify
the known flaky test.

## Known limitations

- No presenter notes, laser pointer, or remote-control — explicitly
  out of scope for this phase, and not listed in the shortcuts dialog.
- The slide navigator's thumbnails are session-cached, not persisted —
  a fresh app launch regenerates them once, same tradeoff Phase 9's
  gallery cache already makes.
- Selection restoration for `selectedGroupIds` uses a live
  `AppState` read at mount time (not the same click-time-ref pattern
  as `selectedElementIds`) — a narrower risk than the id case (no
  group-selection e2e coverage triggers it today), left as a smaller,
  documented gap rather than adding a second reactive ref for a
  rarely-used state.
