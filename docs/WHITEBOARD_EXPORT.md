# NexaNote Professional Whiteboard Export (Phase 11)

A dedicated export dialog — entire board or current selection, PNG or
SVG, background/scale/padding options, a live dimension estimate with
safety warnings — extending (not replacing) the existing one-click
quick-export toolbar buttons. See
[WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md) for the
editor this is wired into.

## Architecture: two modules, split for lazy loading

- **`src/lib/whiteboard/whiteboardExportGeometry.ts`** — pure,
  Excalidraw-free logic: types, `resolveExportSelection`, a small own
  bounding-box calculation (`computeApproximateBounds`), dimension
  estimation/safety validation, background/filename/link-privacy
  helpers, and SVG security auditing/sanitization. Statically
  importable from anywhere, including `WhiteboardExportDialog.tsx`
  (which needs to recompute the live dimension estimate synchronously
  on every option change).
- **`src/lib/whiteboard/whiteboardExport.ts`** — the actual renderer:
  `performWhiteboardExport`, built on Excalidraw's own `exportToBlob`/
  `exportToSvg`. Imports `@excalidraw/excalidraw` at module scope, so
  — like every other Excalidraw-dependent module in this codebase — it
  is only ever reached via a dynamic `import()` from
  `WhiteboardEditorView.tsx` (an eagerly-loaded file), never a static
  import. Reuses `whiteboardExportImport.ts`'s existing
  `triggerDownload` helper — the quick-export toolbar buttons and this
  dialog write files the exact same way.

This split exists specifically so the dialog's live estimate never
needs Excalidraw loaded just to show a number — confirmed by grepping
the production build's eager `index-*.js` bundle for zero occurrences
of `exportToBlob`/`exportToSvg`.

## Entire-board vs. selection scope

**Entire board**: every non-deleted element in the scene, passed
straight to Excalidraw's own exporter, which computes its own
authoritative bounds internally (stroke width, arrowheads, rotation,
bound text, all handled by the same code path the app's original
quick-export buttons already relied on) — never a second, competing
bounds engine.

**Selection**: `resolveExportSelection(elements, selectedElementIds)`
resolves the *real*, structurally complete set to export — never the
raw selected ids. Policy:

1. Start from the selected, non-deleted elements.
2. A selected element's bound children (bound text, a connector's
   label) always follow it.
3. Any element sharing a group id with a selected element joins the
   export (whole-group semantics).
4. A selected frame pulls in everything it contains
   (`frameId === frame.id`).
5. A second bound-element pass covers labels/text pulled in only via
   steps 3/4.

Deliberately **not** included: a selected connector's start/end shapes
(selecting one arrow must not silently pull in two distant nodes and,
transitively, whatever *they* connect to), and a selected shape's
connectors (the inverse). Only structural *children* are implied by a
selection, never sibling relationships — verified in
`e2e/whiteboardExport.spec.ts`'s "selection export" test, which
selects one decision node in the Flowchart Starter template and
asserts the distant "Do the work"/"Address feedback" nodes are absent
from the output while the decision node's own bound label is present.

## PNG

Built on `exportToBlob({ elements, appState, files, exportPadding,
getDimensions })`. `getDimensions` is Excalidraw's own hook for scale
— returning `{ width: naturalWidth × scale, height: naturalHeight × scale, scale }`
multiplies the *raster* output, never the scene geometry itself
(confirmed: no `updateScene` call anywhere in the export path).
Background is controlled via `appState.exportBackground`/
`viewBackgroundColor`:

| Option | `exportBackground` | `viewBackgroundColor` |
|---|---|---|
| White | `true` | `#ffffff` |
| Current canvas | `true` | the scene's own background, falling back to white if empty |
| Transparent | `false` | irrelevant |

Verified via a real pixel decode in `e2e/whiteboardExport.spec.ts`
(drawing the exported PNG onto an in-browser `<canvas>` and reading
`getImageData`'s alpha channel) — not just a byte-count/file-size
proxy — that transparent background produces alpha `0` at a corner
with no content, and white background produces alpha `255`.

## SVG

Built on `exportToSvg({ elements, appState, files, exportPadding })`,
serialized via `XMLSerializer`, then passed through two independent
layers before being written:

1. **Upstream prevention** (`stripInternalLinksForExport`,
   `resolveFilesForSafeSvgExport` — see "Privacy" below) — the leaks
   are prevented from ever reaching the SVG serializer in the first
   place.
2. **`sanitizeSvgString`** — defense-in-depth: strips any `<script>`,
   `on*=` event-handler attribute, or `<foreignObject>` that somehow
   still made it through. `auditSvgSecurity` (used in tests, and
   available for a future pre-write check) flags the same issues plus
   external `http(s)` references, internal `asset:`/`asset.localhost`
   URLs, and raw `nexanote://page/` URIs, for verification.

Scale for SVG only affects the exporter's own `exportScale` (declared
dimensions) — the output stays a real vector document, never
rasterized, per the directive's own requirement.

## Local images

Live whiteboard files are loaded via `resolveAttachmentDisplayUrl`
(see `whiteboardImages.ts`) as a Tauri `asset:`/`https://asset.localhost`
URL — efficient for in-app rendering (same-origin to the WebView), but
Excalidraw's SVG exporter embeds a file's `dataURL` verbatim into an
`<image href="...">` attribute. Left as-is, that would leak the
internal asset URL (and thus the app's local file layout) into a file
the user might share. `resolveFilesForSafeSvgExport` re-fetches each
non-`data:` file and re-encodes it as a real, self-contained
`data:image/...;base64,...` URI before SVG export — PNG export never
has this problem in the first place, since it rasterizes to pixels and
no URL text ever reaches the output. A failed fetch drops that image
from the export rather than leaking the internal URL or failing the
whole export.

## Page-link privacy

A page-link card shows a human-readable page title on canvas, but its
underlying Excalidraw `.link` is a real `nexanote://page/<uuid>` URI —
and Excalidraw's SVG exporter wraps a linked element in a real `<a
href="...">`. `stripInternalLinksForExport` clears any `nexanote://`
link before export (the live scene is never touched — this operates
on the already-snapshotted export elements only); the link is only
ever meaningful inside the live app, so a static export loses nothing
a viewer of the file could have used anyway. Verified end-to-end: a
saved page-link card's title text is present in the exported SVG, its
raw URI is not.

## Dimension safeguards

`estimateExportDimensions` (in the geometry module, no Excalidraw
needed) computes `(contentBounds + padding×2) × scale` from the
dialog's own lightweight `computeApproximateBounds` — an axis-aligned
box over each element's rotated corners, good enough for a live *UI
estimate*; the real, authoritative bounds always come from Excalidraw's
own exporter at actual render time, not this approximation.
`validateExportDimensions` classifies the estimate:

- **ok** — proceeds normally.
- **warn** (≥40 megapixels) — a visible, non-blocking notice in the
  dialog; export still proceeds.
- **block** (≥120 megapixels, or either side over 16,000px) — the
  Export button is disabled and a clear reason is shown; the renderer
  never starts, so the WebView is never asked to allocate an unsafe
  canvas.

The same check runs again inside `performWhiteboardExport` itself
(not just the dialog's display), so a stale dialog state can't bypass
it.

## Write-safety

`performWhiteboardExport` takes a single, already-captured snapshot
(`elements`/`appState`/`files`, read once when the dialog opens) and
only ever calls Excalidraw's *read-only* export functions — no
`updateScene`, no repository write. Verified end-to-end: exported
scene JSON is byte-identical before and after both cancelling the
dialog and completing a real export; selection/timestamp/revision are
untouched (there is no code path from this feature to any of them).

## Filenames

`<sanitized-title>-YYYY-MM-DD-HHmm.<ext>` — reuses the exact
`sanitizeFilename` character-stripping rules the existing quick-export
buttons already use, never a raw UUID.

## Accessibility

The dialog reuses `SidePanel`'s existing focus-trap/Escape/
backdrop-click/focus-return contract (the same one `WhiteboardCustomizationPanel`/
`WhiteboardLayoutPanel` already use) — no new dialog architecture.
Every option group is a real `<fieldset>`/`<legend>` with a labeled
`role="radiogroup"`; the dimension estimate is a `role="status"`
region; warnings/errors are `role="alert"`.

## Performance

- One scene snapshot per dialog session (captured on open, never
  re-read from the live Excalidraw API while the dialog is open) —
  changing an option only recomputes the lightweight geometry
  estimate, never re-serializes the scene.
- The dialog's own child components (and the Excalidraw-dependent
  renderer) are never eagerly loaded — see "Architecture" above.
- No thumbnail regeneration, no autosave, no revision — this feature
  has no repository write path at all.

## Security

No network request of any kind occurs during export (verified in
`e2e/whiteboardExport.spec.ts`) — `resolveFilesForSafeSvgExport`'s
`fetch()` calls target only `asset:`/`asset.localhost` (same-origin to
the WebView, already covered by the existing attachment CSP scope —
see [SECURITY.md](SECURITY.md)) or already-embedded `data:` URIs, never
a remote host. No Tauri capability was added or broadened for this
phase.

## PDF status

**Deferred, not implemented.** No existing trusted local PDF-rendering
infrastructure in this codebase is suited to rendering an arbitrary
Excalidraw scene (the existing PDF tooling — `docs/PDF_TOOLS.md`/
`docs/PAGE_TO_PDF_EXPORT.md` — is built around page *text* content, not
canvas scenes), so a whiteboard PDF export is not exposed as an
option, per the directive's own explicit guidance not to add PDF
merely to satisfy a checklist.

## Known limitations

- The dialog's live dimension estimate uses its own lightweight
  rotated-corner bounding-box approximation, not Excalidraw's exact
  internal geometry (stroke width, precise curve bounds, etc.) — by
  design (keeps the estimate Excalidraw-free and synchronous); the
  real export always uses Excalidraw's own authoritative bounds.
- No cancellation mid-render: PNG/SVG rendering is not natively
  interruptible via Excalidraw's exporter API, so the dimension
  safeguard's block threshold is the actual prevention mechanism for
  unsafely large exports, not a cancel button.
- No export-options-remembered-as-preference yet — every dialog
  session starts from the same defaults (PNG / White / 1× / Medium
  padding / Entire whiteboard).
