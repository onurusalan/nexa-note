# NexaNote User-Saved Whiteboard Templates — Implemented

Lets a user turn one of their own whiteboards into a reusable template
(name/description/category), manage a personal library of them, and
create new whiteboards from either their own templates or the built-in
gallery (see [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)
"Templates"). Extends, rather than replaces, the existing
`whiteboards.is_template`/`template_category` columns — reserved unused
since migration 0007.

## Schema

Migration 0010 adds one nullable column, `template_description TEXT
NULL` (`ALTER TABLE`, no rebuild — same precedent as migration 0009's
`thumbnail_data_url`). A template is simply a `whiteboards` row with
`is_template = 1`; it shares every other column (`title`, `scene_json`,
`scene_hash`, timestamps) with an ordinary whiteboard. See
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Repository (`src/repositories/whiteboardRepository.ts`)

Six new methods, all built on the existing `whiteboards`/
`whiteboard_files` tables — no new table:

- `listUserTemplates()` — `is_template = 1 AND trashed_at IS NULL`.
- `saveWhiteboardAsTemplate({ title, description, category, sceneJson, duplicateFilesFrom })`
  — creates a **new** row; never mutates the source whiteboard.
  `duplicateFilesFrom`, if given, copies every `whiteboard_files` row
  from that whiteboard id to the new template's id (same
  `relative_path` — the underlying attachment file is content-addressed
  and immutable, so multiple rows can safely reference it without
  copying bytes).
- `updateTemplateMetadata(id, { title, description, category })` —
  title/description/category only, never `scene_json`. Throws if `id`
  isn't a template.
- `duplicateTemplate(id)` — deep-copies scene + files into a new
  template titled `"<title> copy"`.
- `deleteTemplatePermanently(id)` — templates have **no Trash step**:
  deletion is immediate, gated only by a UI confirmation dialog (unlike
  ordinary whiteboards, which move to Trash first). Throws if `id`
  isn't a template.
- `createWhiteboardFromTemplate(templateId, title?)` — the "Use this
  template" action: creates a brand-new ordinary whiteboard
  (`is_template = 0`) from the template's current scene + files. Never
  mutates the template.

## Privacy: Page Links and Local Images (`src/lib/whiteboard/templatePrivacyScan.ts`)

Before saving a whiteboard as a template (or importing an
`.excalidraw` file as one), the scene is scanned for two concerns a
template shouldn't silently carry:

- **Page links** (`nexanote://page/<uuid>` on an element's `.link` —
  see [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md) "Page
  Links") — a real page id on *this* database that means nothing (or
  worse, means something unrelated) once the template is
  duplicated/exported/shared.
- **Local images** (`type: "image"` elements referencing a `fileId`
  only this whiteboard's `whiteboard_files` rows resolve to a real
  file on disk).

`scanSceneForPrivacyConcerns(sceneJson)` returns real counts (never
fabricated), and `SaveAsTemplateDialog.tsx` only shows the warning
section when at least one concern is actually present. The user
chooses, per concern:

- **Page links** — remove (default) or keep.
- **Local images** — remove (default), or keep (copies the real
  `whiteboard_files` rows via `duplicateFilesFrom` at save time).

`stripPageLinks`/`stripLocalImages` are pure string-in/string-out
functions (return the exact same string, not a new one, when nothing
needed stripping) — `stripLocalImages` removes the image element
entirely rather than leaving a dangling `fileId` reference, since
without a copied `whiteboard_files` row it would otherwise render as a
permanently-broken image.

## UI

- **Save as template** (`src/components/whiteboard/SaveAsTemplateDialog.tsx`,
  wired into `WhiteboardEditorView.tsx`'s toolbar): captures the
  *live* Excalidraw scene (via `serializeAsJSON` on the open canvas,
  not a stale saved snapshot) at the moment the dialog opens, so the
  privacy scan and the eventual save both reflect exactly what's on
  screen — not what was last autosaved.
- **Templates tab** (`src/views/WhiteboardsHomeView.tsx`, alongside the
  existing Boards/Trash tabs): search by name/category/description;
  each card offers Use/Edit/Duplicate/Export/Delete.
  - **Edit** (`EditTemplateMetadataDialog.tsx`) — rename + recategorize
    + re-describe; never touches the template's scene.
  - **Export** — downloads the template's own stored `scene_json`
    directly as a real `.excalidraw` file
    (`exportSceneJsonAsExcalidrawFile`) — no live canvas needed, since
    the stored string is already in the exact format a live export
    would produce.
  - **Import** (`ImportTemplateDialog.tsx`) — a real `.excalidraw` file
    is parsed via Excalidraw's own `loadFromBlob` (the same function
    the whiteboard editor's own import uses), scanned for page links,
    and saved as a new template after naming it. **Local images are
    always stripped on import, not a user choice** — see "Known Gaps."
- **`TemplatePickerDialog.tsx`** ("New from template", opened from the
  Boards tab) now shows a "Your templates" section above the 5
  built-in ones whenever at least one user template exists — selecting
  one calls `createWhiteboardFromTemplate`, selecting a built-in one
  still uses the original static-`scene_json` path.

## Known Gaps

- **Imported images are never carried over.** An `.excalidraw` file's
  embedded images live only in Excalidraw's own in-memory `BinaryFiles`
  map when parsed via `loadFromBlob` — there is no `whiteboard_files`
  source whiteboard id to `duplicateFilesFrom`, so keeping them would
  mean a template with silently-broken image elements. `ImportTemplateDialog`
  states this plainly rather than offering a non-functional "keep
  images" choice.
- **No thumbnail generation for templates.** Ordinary whiteboards get
  a real rendered thumbnail when closed after drawing (see
  [WHITEBOARD_ARCHITECTURE.md](WHITEBOARD_ARCHITECTURE.md)
  "Thumbnails"); templates are never opened as a live canvas
  themselves; a template's card falls back to the fixed icon
  placeholder until/unless a future slice generates one from
  `scene_json` directly.
- **No template categories are enforced server-side** —
  `template_category` is a plain nullable `TEXT` column; the UI only
  ever offers `TEMPLATE_CATEGORIES` (`src/lib/whiteboard/templates.ts`)
  plus "Other," so the category filter stays meaningful without a DB
  constraint narrowing future category additions.

## Testing

- **Vitest** (`src/db/__tests__/migration0010.test.ts`, 4 tests): fresh
  apply with existing rows defaulting to `NULL`, idempotence, store/
  retrieve a real description, `PRAGMA integrity_check`/
  `foreign_key_check`.
- **Vitest** (`src/repositories/__tests__/whiteboardRepository.test.ts`,
  9 new tests under "user-saved templates"): create-as-template leaves
  the source untouched, list excludes ordinary whiteboards/trashed
  templates, `whiteboard_files` duplication (and non-duplication of the
  source's own rows), metadata update + refusal on a non-template,
  duplicate (deep-copies scene + files) + refusal on a non-template,
  delete-immediately (no Trash step) + refusal on a non-template +
  survival of an unrelated whiteboard on a refused call,
  create-from-template (+ default title) + refusal on a non-template.
- **Vitest** (`src/lib/whiteboard/__tests__/templatePrivacyScan.test.ts`,
  12 tests): zero counts for a clean scene, real page-link/local-image
  counting, external-link non-counting, deleted-element exclusion,
  malformed-JSON safety, both strip functions' no-op-returns-same-string
  behavior.
- **Playwright** (`e2e/userWhiteboardTemplates.spec.ts`, WebKit, 6
  tests): save-a-real-whiteboard-as-template → use it → a brand-new
  whiteboard with the same real content; edit/duplicate/delete loop
  (with the original surviving a duplicate's deletion); search
  filtering by name/category/description; the picker's "Your
  templates" section listing a real user template above the built-in
  gallery; importing a real `.excalidraw` file end-to-end; a real
  network-request audit.
