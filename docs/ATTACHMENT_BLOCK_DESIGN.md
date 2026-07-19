# NexaNote Attachment Block Design System

## The Bug, Root-Caused

The user reported a PDF block rendering with concatenated, unstyled
text: `filename.pdfPDF · 399 KB · 9 pages` and
`OpenOpen externallyShow in FinderReplaceRemove`. Static analysis found
the exact cause: `pdfBlock.tsx` and `genericFileBlock.tsx` rendered
markup using hand-named CSS classes (`nn-pdf-card`, `nn-pdf-card-name`,
`nn-pdf-card-meta`, `nn-pdf-card-actions`, `nn-pdf-viewer`,
`nn-pdf-toolbar`, `nn-file-card`, ...) that **had no corresponding CSS
rule anywhere in the codebase** — confirmed by grepping `src/App.css`
for every `nn-pdf-*`/`nn-file-*` selector and finding zero matches (only
`nn-image-*`, from `imageBlock.tsx`, had real CSS). Every title,
metadata span, and action button was therefore laid out with pure
browser defaults: no flexbox, no gap, no padding, no border — hence
adjacent text nodes rendering visually concatenated. `audioBlock.tsx`
(built in a later session) never had this bug because it was written
with inline Tailwind utility classes directly rather than referencing
custom class names that were never given CSS.

## The Fix

`pdfBlock.tsx` and `genericFileBlock.tsx` were rewritten to use plain
Tailwind utility classes — the same pattern `audioBlock.tsx` already
used correctly — via a small shared component set,
`src/components/attachments/AttachmentCard.tsx`:

- `AttachmentCardShell` — the card container (border, background,
  rounded corners, flex row).
- `AttachmentIcon` — the leading icon square.
- `AttachmentInfo` — title + metadata, **stacked on separate lines**,
  each truncating independently with a `title` tooltip for the full
  filename — never concatenated.
- `AttachmentAction` — a single icon+label button, its own element with
  its own hit target, tooltip, and disabled state — never bare adjacent
  text nodes.
- `AttachmentActions` — a wrapping flex row of `AttachmentAction`s (uses
  `flex-wrap`, so narrow page widths reflow to a second line rather
  than overflowing).
- `AttachmentCaptionInput`, `AttachmentErrorState`,
  `AttachmentLoadingState`, `AttachmentUploadPlaceholder` — the
  idle/loading/missing-file states, shared across both PDF and generic
  file blocks (previously each block reimplemented these states with
  its own, equally unstyled, custom classes).

The PDF embedded viewer's toolbar, page-number input, zoom controls,
rotate/thumbnail/search toggles, password prompt, search panel, and
thumbnail sidebar were **all** in the same unstyled state (same root
cause) and were converted to Tailwind utilities directly in
`pdfBlock.tsx` (a toolbar's shape doesn't fit the card-shaped shared
components above, so it uses local utility-class constants
`toolbarButtonClass`/`toolbarTextButtonClass` instead, kept consistent
with the same visual language: `text-muted-foreground`,
`hover:bg-muted`, `hover:text-foreground`, `disabled:opacity-40`).

## Visual Rules Actually Applied

- **Title** — its own row, `text-sm font-medium`, `truncate` with a
  native `title=` tooltip for the full name on hover.
- **Metadata** — its own row below the title, `text-xs
  text-muted-foreground`, joined with ` · ` only between non-null
  parts (a missing page count or size never leaves a stray separator).
- **Actions** — each in its own `<button>` with icon + label, `gap-1.5`
  between icon and text, `gap-1` between buttons, wrapping at narrow
  widths rather than overflowing or clipping.
- **Selection/hover** — subtle `hover:bg-muted` on action buttons; the
  card shell itself uses the existing `border-border`/`bg-muted/20`
  tokens already used elsewhere (audio block, image block), not a new
  ad-hoc color.
- **Caption** — a separate row below the card, small and muted, not a
  giant disconnected input.

## Test-Hook Classes (Not Styling)

The pre-existing Playwright suite (`e2e/fileAttachments.spec.ts`, 26
tests) selected elements by the old class names
(`.nn-pdf-card`, `.nn-pdf-card-name`, `.nn-pdf-canvas`, ...). Rather
than rewrite ~30 assertions under time pressure (risking a selector
mistake that silently weakens coverage), those class names were
**kept as pure selector hooks** — passed through the shared
components via an explicit `testHookClassName`/
`titleTestHookClassName`/`metadataTestHookClassName` prop — alongside
the real Tailwind styling. They carry no CSS rule of their own; they
exist only so Playwright can find the element. This is the same
reasoning `data-testid` attributes serve elsewhere in the codebase
(e.g. `data-testid="blocknote-editor"`), applied via class name only
because it predates this session and 30 existing assertions already
depended on it.

## What Was Not Touched This Session

- `imageBlock.tsx` was not touched — its `.nn-image-*` CSS was already
  correct and styled; no bug was reported or found there.
- `audioBlock.tsx` was not touched (beyond the crash-safety slice's
  Replace/Remove-disabled-during-processing change) — it already used
  the same correct Tailwind-utility pattern this session applied to
  PDF/file blocks.
- No new dependency was added.

## Testing

- All 26 existing `e2e/fileAttachments.spec.ts` Playwright tests pass
  unmodified in behavior (only their underlying selectors' class names
  were preserved as hooks, not the assertions themselves).
- All existing Vitest tests for `PdfAndFileBlock.test.tsx` pass
  unmodified.
- `npm run typecheck` / `npm run lint` clean.
