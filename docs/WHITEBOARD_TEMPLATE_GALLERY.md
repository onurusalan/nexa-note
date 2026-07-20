# NexaNote Professional Template Gallery (Phase 9)

Replaces the original plain text-list "New from template" picker with
a real gallery: Built-in/My Templates tabs, search, category filter,
real rendered scene thumbnails, a full read-only preview, a bounded
Recently Used list, and user-template management folded into the same
dialog. See [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)
"Templates" for how built-in templates are defined, and
[USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md) for the
user-template CRUD this gallery reuses rather than reimplements.

## Data model

`src/lib/whiteboard/templateGallery.ts` defines one unified
`GalleryTemplate` shape for both origins:

```ts
interface GalleryTemplate {
  id: string; title: string; description: string; category: string;
  origin: "built-in" | "user"; sceneJson: string;
  complexity: "simple" | "medium" | "advanced";
  bestFor: string | null; includedSections: readonly string[];
  keywords: readonly string[];
  storedThumbnailDataUrl: string | null;
  privacy: { hasLocalImages: boolean; hasPageLinks: boolean } | null;
}
```

`builtInToGalleryTemplate`/`userTemplateToGalleryTemplate` adapt the
two underlying sources (`WhiteboardTemplate` from `templates.ts`, and
a `Whiteboard` row with `is_template = 1`) into this one shape, so the
gallery's search/filter/card-rendering code never branches on origin
except where it structurally must (thumbnail source, action handlers).

- **Complexity** (`templateMetadataCatalog.ts`,
  `computeTemplateComplexity`) is deterministic, not authored:
  `score = liveElementCount + structuralConnectorCount × 3`;
  `simple ≤ 25`, `medium ≤ 45`, else `advanced` — thresholds calibrated
  against the real computed scores across all 20 built-in templates
  (range 14–72 at the time this was written), not picked to hit a
  target distribution. A structural connector is an arrow with both
  `startBinding` and `endBinding` (see
  [WHITEBOARD_CONNECTORS.md](WHITEBOARD_CONNECTORS.md)) — a
  free-floating decorative line doesn't count.
- **`bestFor`/`includedSections`/`keywords`** (`templateMetadataCatalog.ts`,
  `TEMPLATE_GALLERY_METADATA`) are hand-authored per built-in template
  id, not scraped from on-canvas text at runtime — so the gallery's
  metadata stays correct even if a template's visible wording changes,
  and doesn't silently go blank if a label is renamed. User templates
  have no entry here (`bestFor: null`, empty `includedSections`) —
  there's no author-supplied metadata for something a user saved
  themselves; only their own title/description/category apply.
- **`privacy`** is `null` for built-in templates (nothing to scan — they
  ship as static, already-clean data) and computed for user templates
  via the existing `scanSceneForPrivacyConcerns` (see
  [USER_WHITEBOARD_TEMPLATES.md](USER_WHITEBOARD_TEMPLATES.md)
  "Privacy") — reused directly, not duplicated.

## Search

`searchGalleryTemplates(templates, query, category)` matches the query
(case-insensitively, via `.toLocaleLowerCase("tr")` — the same
Turkish-aware fold `findReplace.ts` already established, so "İstanbul"
and "istanbul" match regardless of the dotted/dotless İ/I/ı pairs
plain `.toLowerCase()` gets wrong) against title, description,
category, `bestFor`, keywords, and included sections. Category
filtering is a separate, combinable `AND` — searching "kanban" while
filtered to "Education" correctly produces zero results rather than
ignoring the filter.

## Thumbnails

Two different storage strategies for the two origins, both producing
a **real rendered PNG of the actual scene** — never a generic icon:

- **User templates** get a real, persisted thumbnail: `WhiteboardEditorView.tsx`'s
  `handleSaveAsTemplate` renders one via
  `renderSceneThumbnailFromJson` (from the *final*, possibly
  page-link/local-image-stripped `sceneJson` actually stored — not the
  live canvas — so the thumbnail never shows content the saved
  template doesn't actually have) and persists it to the same
  `whiteboards.thumbnail_data_url` column ordinary whiteboards use
  (migration `0009_whiteboard_thumbnails` — see
  [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)
  "Thumbnails"). Best-effort and fire-and-forget: a rendering failure
  is logged and never surfaces as a "save as template" error.
- **Built-in templates** have no database row at all (they're static,
  bundled JS objects), so there is nothing to persist a thumbnail to —
  they're rendered on demand and cached only in memory for the current
  app session (`thumbnailCache.ts`). This is a deliberate, documented
  choice, not an oversight: `WHITEBOARD_TEMPLATES` only changes across
  an app version upgrade (a fresh process), so a session-lived cache is
  already correct — repeatedly opening the gallery within one session
  never re-renders the same template twice.

### Rendering (`sceneThumbnail.ts`)

`renderSceneThumbnailFromJson(sceneJson, maxDimension)` parses the
scene via Excalidraw's own `loadFromBlob` (the same defensive,
validating parse real Excalidraw file-open uses — reused rather than
hand-rolling a parallel JSON schema check) and renders it with
`exportToBlob`. Returns `null` (not a broken image, not a thrown
error) for an empty or unparseable scene, letting the gallery card
fall back to a neutral placeholder icon.

**Lazy-loading constraint**: `sceneThumbnail.ts` imports
`@excalidraw/excalidraw` at module scope, so nothing that is
eagerly-loaded (`WhiteboardsHomeView.tsx`, `TemplatePickerDialog.tsx`,
`TemplatePreviewDialog.tsx` — all reachable from `AppRoutes.tsx`'s
static imports) may statically import it. The two thumbnail dimension
constants those files need are split into a separate,
Excalidraw-free `thumbnailConstants.ts`; `TemplateThumbnail.tsx` (the
actual rendering component) reaches `thumbnailCache.ts` — and
therefore `sceneThumbnail.ts` — only via a dynamic `import()` inside a
`useEffect`.

### Caching (`thumbnailCache.ts`)

An in-memory `Map` keyed by `computeVersionHash(templateId, sceneJson,
RENDERER_VERSION)` — reusing the existing SHA-256 primitive from
`versionHash.ts` rather than a second hashing implementation. Two
correctness properties beyond a plain cache:

- **Deduplication**: concurrent requests for the same key share one
  in-flight `Promise` (`inFlight: Map<string, Promise<...>>`) instead
  of triggering a redundant render each.
- **Stale-result protection**: a module-level `generation` counter,
  bumped by `bumpThumbnailGeneration()`, is captured as the *first
  synchronous statement* in `getCachedThumbnail` — before the
  `await` on `computeThumbnailCacheKey`. Capturing it after that
  `await` would let a generation bump issued in the gap between the
  call and its first suspension point be wrongly absorbed as "current"
  rather than correctly recognized as "happened after this request
  started," letting a slow, now-stale render silently overwrite a
  cache entry a later, faster render already correctly populated.
  (This exact bug was caught by a dedicated Vitest test before it
  shipped — see "Testing" below.)

## Preview (`TemplatePreviewDialog.tsx`)

A large, read-only dialog: the real scene rendered at
`PREVIEW_THUMBNAIL_MAX_DIMENSION` (960px, vs. a card's 320px),
category/complexity/origin badges, privacy indicators, description,
"best for," included sections, and a "Use Template" action. Never
mounts a live, editable Excalidraw instance — a static image is both
simpler and structurally guarantees read-only (there is no editor API
to misuse).

Hand-built focus-trap/Escape/backdrop-click/focus-return, the same
contract `ConfirmationDialog.tsx`/`SidePanel.tsx` already establish —
with one addition: the preview's Escape-key listener is registered in
the **capture phase** (`addEventListener("keydown", handler, true)`
and `event.stopPropagation()`) specifically so pressing Escape while
the preview is open closes only the preview, not the `SidePanel`
gallery behind it. Both dialogs bind their own Escape handler to
`document`; without the capture-phase interception, `SidePanel`'s
bubble-phase handler would also fire and close the entire "New from
template" panel — a real stacked-dialog bug caught and fixed while
building this, not a hypothetical.

## Recently Used (`recentTemplates.ts`)

A `localStorage`-backed, bounded (8 entries) most-recently-used-first
list, keyed by template id — an exact structural mirror of the
existing `recentComponents.ts` pattern (see
[WHITEBOARD_COMPONENTS.md](WHITEBOARD_COMPONENTS.md)). Pruned against
the currently-known set of template ids on every gallery open
(`pruneRecentTemplateIds`) so a deleted user template or a
template removed in a future app version never leaves a dead entry.
Shown only when the search box is empty and the category filter is
"All," filtered to whichever tab (built-in/user) is currently active.

## Accessibility contract

The built-in section is a real `role="list"` labeled "Whiteboard
templates," `role="tab"`/`role="tablist"` for the source tabs, and
`role="radiogroup"`/`role="radio"` for the category filter (not a
`<select>`, so screen-reader and keyboard behavior is consistent with
the tabs). Every card's primary action remains a single `<button>`
whose accessible name is `Use {title} template` — title-inclusive,
preserving every pre-Phase-9 e2e lookup pattern (`getByRole("button",
{ name: /template title/i })`). Every *new* secondary action (Preview,
Rename, Duplicate, Export, Delete) deliberately carries a **generic**
label — never the template title — specifically so it can never
collide with a title-based lookup. Card counts should be asserted via
`getByRole("listitem")`, not `getByRole("button")`, since a card can
now have more than one button.

## Security

No network requests, no remote fonts/CDN assets, no telemetry — every
thumbnail is rendered locally from data already on disk or bundled in
the app; verified by a dedicated e2e test that asserts zero
non-`localhost`/`blob:`/`data:` requests while browsing, searching,
and previewing.

## Testing

- **Vitest**: `templateMetadataCatalog.test.ts` (12), `templateGallery.test.ts`
  (21, including Turkish search terms — "müşteri" → User Journey,
  "süreç" → Flowchart Starter, "toplantı" → Meeting Agenda),
  `recentTemplates.test.ts` (8), `thumbnailCache.test.ts` (7, including
  the generation-capture-timing regression test above).
- **Playwright** (`e2e/whiteboardTemplateGallery.spec.ts`, WebKit): a
  built-in card renders a real `data:image/png` thumbnail (not a
  fallback icon); the preview shows a real rendered scene and real
  metadata, and "Use Template" from the preview creates a real
  whiteboard; the preview traps focus, closes on Escape without
  closing the gallery behind it, and returns focus to its trigger;
  using a template records and surfaces it under Recently Used; no
  external network requests occur while browsing/searching/previewing;
  a user template saved from a genuinely empty whiteboard (the
  closest realistic "no real content to render" case reachable through
  the actual UI — there is no seeding hook in this harness for an
  artificially corrupt `scene_json` row) does not crash the gallery
  and the rest of the gallery (tabs, other cards, counts) keeps working
  normally.
- **Updated for the redesign**: `builtInTemplateGallery.spec.ts`,
  `userWhiteboardTemplates.spec.ts`, and `whiteboards.spec.ts` — card
  counts switched from `getByRole("button")` to `getByRole("listitem")`,
  the category filter test switched from `.selectOption` to clicking a
  `role="radio"`, and the user-template picker test now clicks the "My
  Templates" tab before asserting the user template's card is there
  (and additionally asserts it is *not* in the built-in list, proving
  the tab separation is real).

## Reuse from the blank-whiteboard onboarding surface (Phase 10)

`TemplatePickerDialog` is also opened directly from inside the editor
now (previously only reachable from the Whiteboards home screen) — the
blank-whiteboard starter surface's "Start from template" action. On
selection, the chosen template's scene is applied onto the *current*
blank board (via Excalidraw's own `loadFromBlob`) rather than creating
a second whiteboard row and navigating away. This is the same gallery
component, same search/filter/preview/Recently Used — not a second,
simplified picker. See
[WHITEBOARD_ONBOARDING.md](WHITEBOARD_ONBOARDING.md).

## Known gaps

- Built-in template thumbnails are never persisted — only cached for
  the current app session. Reopening the app always re-renders them
  once. This trades a small amount of repeated CPU work at each
  fresh launch for zero added schema/storage for content that never
  changes within a single running app version.
- The "no crash on an invalid user template" test exercises the
  closest state reachable through the real UI (an empty scene), not a
  literally malformed `scene_json` string — this harness has no
  seeding mechanism for directly injecting a corrupt database row.
