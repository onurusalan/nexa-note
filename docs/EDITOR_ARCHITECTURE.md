# NexaNote — Editor Architecture (Phase 2A)

This document covers the real block editor introduced in Phase 2A:
BlockNote integration, content persistence, autosave, and the safety
rules that keep it consistent with the rest of NexaNote's architecture
(see docs/ARCHITECTURE.md for the app-wide picture). It does not cover
attachments, PDF, databases, calendar, AI, or any other Phase 2B+ feature
— none of those exist yet.

## Packages and Licensing

`@blocknote/core`, `@blocknote/react`, `@blocknote/shadcn` (all `0.51.4`,
MPL-2.0). See docs/DEPENDENCIES.md "BlockNote Licensing" for the full
license analysis. No XL, AI, or commercial BlockNote package was
installed.

## Schema Version vs. Migration Version

Two independent version numbers exist and must not be confused:

- **Database migration version** (`schema_migrations` table, `src/db/
  migrationRunner.ts`) — versions the SQL table/column/trigger structure.
  Phase 2A added migration `0002_page_content_touch_trigger` (a trigger
  only; no column changes — see "Save Concurrency and Atomicity" below).
- **Editor content schema version** (`PAGE_CONTENT_SCHEMA_VERSION`, defined
  in `src/domain/page.ts` and re-exported from `src/domain/pageContent.ts`)
  — versions the *shape of `page_contents.content_json`* (currently: "a
  JSON array of BlockNote `Block` objects"). Currently `1`. A future
  BlockNote major version with an incompatible block format would bump
  this and require an application-layer content converter, independent of
  any database migration.

## Existing Empty-Content Compatibility

Phase 1A's `createPage` already wrote `schema_version = 1` and
`content_json = "[]"` for every new page. Phase 2A treats `[]` as exactly
"no content yet": `toInitialBlocks` (`src/lib/pageContentCodec.ts`) maps
an empty stored array to `undefined`, which tells BlockNote's
`useCreateBlockNote` to create its own default single-empty-paragraph
document rather than being handed a hand-crafted fake block. No
conversion migration was needed — every existing Phase 1 page opens
correctly in the Phase 2A editor with no schema change and no database
reset.

## Stored Content Format

`page_contents.content_json` is a JSON array of BlockNote `Block` objects,
serialized with `JSON.stringify` (`serializeBlocks`) and parsed with
`JSON.parse` inside a single controlled boundary (`parseStoredContent`),
both in `src/lib/pageContentCodec.ts`. Parsed JSON is structurally
validated with a Zod schema (`storedBlocksSchema` in `src/domain/
pageContent.ts`) before being handed to the editor or the plain-text
extractor — never assumed valid. The Zod check is deliberately
*structural* only (each element has `id`/`type`/`props`/`children`), not
an exhaustive per-block-type prop validator — BlockNote's own editor
construction is the final authority on true validity, and duplicating its
per-block-type rules here would be a maintenance burden with little
safety benefit. `.loose()` (Zod v4 passthrough) is used so unknown,
future-compatible fields on a block survive a read→write round trip
unmodified.

## Content Repository Boundary

`PageRepository` (`src/repositories/pageRepository.ts`) gained two
methods rather than a separate repository type, matching how the rest of
page-related persistence is already organized:

- `getPageContent(pageId)` — confirms the page exists, loads and
  validates its `page_contents` row, returns a `PageContent` domain
  object (parsed `blocks`, not a raw JSON string).
- `savePageContent({ pageId, blocks })` — confirms the page exists and is
  not trashed, serializes `blocks`, derives `plain_text` from `blocks`
  itself (**never** taken from the caller — one source of truth, no risk
  of a caller passing text that has drifted from the blocks actually
  being saved), and writes both plus `updated_at` in a single `UPDATE`.

Both throw the existing `AppError` subclasses
(`PageNotFoundError`/`PageTrashedError`/`ValidationError`) plus three new
ones added for content: `ContentNotFoundError`, `InvalidContentError`,
`UnsupportedSchemaVersionError` (`src/domain/errors.ts`).

## Save Concurrency and Atomicity (Why a Trigger)

The hotfix immediately preceding Phase 2A fixed a real bug:
`@tauri-apps/plugin-sql` uses a genuine connection pool with **no session
affinity across separate IPC calls** — a second `execute()` call is not
guaranteed to run on the same physical SQLite connection as the first,
which broke naive multi-statement transactions. `TauriSqlDriver`'s
`CallQueue` (`src/db/callQueue.ts`) serializes all calls to work around
this, and Phase 2A does not bypass it.

Saving body content needs to update both `page_contents` (content/plain
text/its own `updated_at`) and `pages.updated_at` (so "last edited" stays
accurate). Rather than adding a second app-level `UPDATE pages ...`
statement — which would need `withTransaction` to stay safe and
reintroduces exactly the class of risk the hotfix fixed — migration
`0002_page_content_touch_trigger` adds a SQLite `AFTER UPDATE` trigger on
`page_contents` that updates `pages.updated_at` as part of the *same*
statement execution as the triggering `UPDATE`. `savePageContent` is
therefore a single `execute()` call, with no multi-call transaction
needed for this operation. This was verified with a standalone
`node:sqlite` script before being adopted, and is covered by
`src/repositories/__tests__/pageContentRepository.test.ts`.

Within a single edit session, the debounced autosave controller
(`src/lib/autosaveController.ts`) also guarantees only one save is ever
in flight per page: a `notifyChange`/`flush` that arrives while a save is
running does not start a second overlapping save, it sets a "save again"
flag consumed the instant the in-flight save settles, saving whatever
`latestValue` is *at that moment* (not the value that was in flight).
Because saves are strictly sequential this way, an older save's
completion can never overwrite newer content — there is only ever one
write "in the air" per page.

## Debounced Autosave

`AUTOSAVE_DEBOUNCE_MS = 600` (`src/hooks/usePageContentAutosave.ts`),
chosen from the 500–800ms range: comfortably past a normal
inter-keystroke gap so a fast typist never triggers a save mid-word,
while still saving well within the "feels immediate" range once the user
pauses.

Status values (`AutosaveStatus`): `idle` (nothing changed since hydration
yet) → `unsaved` (a real edit happened) → `saving` → `saved`, or `error`
on failure. Rules:

- **No save on hydration.** The controller seeds its "already saved"
  baseline from `initialBlocks` at construction — the value just loaded
  from the repository — so `useCreateBlockNote`'s initial render, and any
  StrictMode double-invoke of the owning effect, can never itself trigger
  a write.
- **Identical content is never re-saved.** Every `notifyChange` and
  `performSave` compares the serialized value against the last-saved
  serialized value first; an undo back to the saved state, or a duplicate
  `onChange` firing with unchanged content, is a no-op.
- **A failed save keeps its content.** `latestValue` is never cleared on
  error; the next `notifyChange` (or a manual `flush`) retries with
  whatever is current at that point, not the value that failed.
- **Page-switch flush.** `usePageContentAutosave`'s effect cleanup calls
  `controller.flush()` before `dispose()`, a best-effort attempt to
  persist a pending debounced edit when leaving a page. This is **not** a
  guarantee — a `flush()` racing an abrupt application close cannot be
  awaited from a synchronous unmount. This is an honestly-documented,
  intentionally small remaining data-loss window; closing the window
  through a blocking "are you sure" confirmation was judged out of scope
  for Phase 2A (see docs/FEATURE_ROADMAP.md).

## Editor Lifecycle

`PageView` renders `<PageBody key={page.id} page={page} />`
(`src/views/PageView.tsx`), and `PageBody` only renders
`<BlockNoteEditor>` once `usePageContent` has resolved successfully. The
`key={page.id}` is deliberate: navigating to a different page **remounts**
`PageBody` (and, once content re-loads, a fresh `BlockNoteEditor` and a
fresh autosave controller) rather than trying to swap content into a live
editor instance. This is what guarantees:

- Content from one page can never leak into another (there is no shared
  mutable editor state across pages — a new mount starts clean).
- React StrictMode's double-invoked effects stay safe — a duplicate mount
  starts from the same already-loaded `initialBlocks`, so it cannot desync
  from what's on screen, and per the autosave rules above, a duplicate
  mount's own flush-on-cleanup is a no-op (nothing changed since its own
  hydration).
- A trashed, not-found, or otherwise-unavailable page never creates an
  editor at all — `PageView` returns its error state before `PageBody`
  (and therefore the content hook and the editor) ever mounts.

## Content Loading Flow

For `/page/:pageId`, `usePage` (page metadata) must reach `success` before
`PageBody` mounts `usePageContent` (body content) — this ordering exists
specifically so an unavailable/trashed page is never briefly followed by
an empty editor before the page-level check catches up. `usePageContent`
states: `loading` → `success` (renders `BlockNoteEditor`) or `error` with
one of four reasons (`not-found`, `invalid-content`, `unsupported-schema`,
`error`), each rendered as the same safe `role="alert"` message — no raw
JSON, SQL, or stack trace ever reaches this text (see `toUserMessage` in
`src/lib/errorMessages.ts`).

## Corrupt-Content Safety

If `content_json` fails to parse or fails structural validation,
`getPageContent` throws `InvalidContentError` and the row is **never**
overwritten — there is no write path in the content-loading flow at all,
only a read. `PageBody` shows the safe error state instead of an editor;
the user can navigate away, and the underlying stored bytes are
untouched, so a future recovery/export workflow (not built in Phase 2A)
has something to work with. Covered by `pageContentRepository.test.ts`'s
"does not overwrite corrupt stored content while loading it".

## Plain-Text Extraction

`extractPlainText` (`src/lib/pageContentCodec.ts`) recursively walks each
block's `content` (inline text/link runs) and `children`, joining
extracted text with newlines. No BlockNote metadata (ids, types, props,
styles) or JSON ever appears in the output. This populates
`page_contents.plain_text` on every save, in preparation for a future
FTS5 search phase — no search index exists yet.

## Save-Status UI

`SaveStatusIndicator` (`src/components/editor/SaveStatusIndicator.tsx`)
is a compact `role="status"`/`aria-live="polite"` text label — not a
toast. It only changes on the meaningful transitions the autosave
controller emits (a real edit, a save starting, a save settling), so it
does not flash on every keystroke. On error, it shows the same
`toUserMessage`-derived safe copy used everywhere else in the app — never
raw SQL/plugin detail.

## Supported Blocks and Restricted Schema

`nexaNoteBlockSchema` (`src/lib/blockNoteSchema.ts`) is a custom
`BlockNoteSchema.create({ blockSpecs: { ... } })` containing only:
paragraph, heading (levels 1–3, per BlockNote defaults), bullet list item,
numbered list item, check list item, quote, code block, divider. Inline
formatting (bold/italic/underline/strike/inline code/link) and BlockNote's
built-in text alignment are unaffected — those are style/props-level
features of the included blocks, not separate block types.

**Explicitly excluded from the schema**: `image`, `video`, `audio`,
`file` (upload infrastructure), `table` (not in the Phase 2A list),
`toggleListItem` (not requested). Restricting the *schema* — rather than
post-filtering the slash menu or formatting toolbar — is what keeps every
BlockNote-provided menu automatically free of unsupported blocks: the
default slash menu, the toolbar's block-type-select, and drag-handle
block-type conversion all enumerate `editor.schema.blockSchema`, so an
excluded block type cannot appear as a broken/no-op menu item anywhere —
there is no filtering logic to keep in sync with the schema separately.

Check list items are Phase 2A **content only** — a checked/unchecked
state stored in `props.checked` inside `content_json` like any other
block prop. They are not connected to any future task-management system,
have no due dates, and create no reminders.

## Visual Design

`BlockNoteView` (`@blocknote/shadcn`) is rendered with `theme="light"`
(explicit, matching the rest of the app, which is currently light-only —
no dark mode exists yet anywhere in NexaNote) inside a
`max-w-3xl mx-auto` container for a readable line length, within the
existing three-column shell. The package's own scoped CSS
(`@blocknote/shadcn/style.css`) is used as-is — no Notion branding, no
marketing header, no custom toolbar buttons beyond what BlockNote ships.

## Known Limitations (Honest, Phase 2A Scope)

- The page-switch/unmount flush is best-effort, not guaranteed — see
  "Debounced Autosave" above.
- No global search UI or FTS5 index consumes `plain_text` yet — it is
  populated for a future phase only.
- No dark mode for the editor (or the app generally).
- Large documents are not virtualized; Phase 2A targets typical
  note-length pages, not extremely large single-page documents.
