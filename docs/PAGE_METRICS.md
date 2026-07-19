# NexaNote Page Metrics and Save Status

A compact, derived summary shown alongside the editor's existing
save-status indicator: word count, character count, an estimated
reading time, and attachment/audio/whiteboard counts when the page
has any. Nothing here is stored — it's recomputed from the live
document on every change, the same pattern already established by the
table of contents (`docs/TABLE_OF_CONTENTS.md`).

## Save Status

Already fully implemented before this slice —
`src/components/editor/SaveStatusIndicator.tsx` covers all four
states (`Saved`/`Unsaved changes`/`Saving…`/`Could not save`) via the
existing autosave controller. This slice adds no new save-status
states; it adds the metrics that sit next to it.

## Word Count

`src/lib/editor/pageMetrics.ts`'s `countWords(text)` uses
`Intl.Segmenter("tr", { granularity: "word" })`, counting only
segments where `isWordLike` is true. The Turkish locale handles both
Turkish and English text correctly (word segmentation isn't
Turkish-specific the way case folding is, but the directive calls out
testing it explicitly against Turkish text, including agglutinated
and apostrophe-joined forms like "İstanbul'da").

**Fallback**: if `Intl.Segmenter` doesn't exist, or throws, `countWords`
falls back to `countWordsFallback` — a plain `text.trim().split(/\s+/u)`
count. Both the primary and fallback paths have direct unit test
coverage (`src/lib/editor/__tests__/pageMetrics.test.ts` includes tests
that delete `Intl.Segmenter` and that replace it with a
throwing constructor, verifying the fallback branch is actually
exercised — not just assumed to work because the primary path does).

## Character Count and Whitespace Policy

`characterCount` is the length of the page's plain-text form (via the
existing `extractPlainText`, shared with export/FTS-adjacent code),
trimmed of leading/trailing whitespace but **including** internal
spaces and the newlines `extractPlainText` inserts between blocks —
the same convention most word processors use for "character count
with spaces."

## Reading Time

`Math.max(1, Math.round(wordCount / 200))` minutes, `0` for an empty
page. 200 words/minute is a widely cited average but explicitly *not*
a scientific or personalized measurement — the UI labels it with a
leading `~` ("~1 min read") to signal it's an estimate.

## Attachment/Audio/Whiteboard Counts

Derived from a plain block-type walk (including nested children):
`image`/`pdf`/`genericFile` blocks count as `attachmentCount`,
`audioNote` as `audioCount`, `whiteboardNote` as `whiteboardCount`.
Shown in the metrics bar only when greater than zero.

## What Is Never Counted

Because every count in this module is derived from `extractPlainText`
or from block *type* alone (never from raw block `props`), the
following can never leak into any metric: attachment UUIDs, internal
page URIs, file paths, hashes, runtime button labels ("Click to
upload a file"), hidden block metadata, or unapproved/partial audio
transcripts (transcription isn't implemented yet — see
`docs/AUDIO_NOTES_ARCHITECTURE.md`; when it is, only an *approved*
transcript's text will ever be eligible for `extractPlainText`, per
that module's own existing documented contract).

## No Side Effects

`usePageMetrics` recomputes only in response to the editor's own
`onChange`, alongside the existing autosave/recovery-draft/table-of-
contents notifiers — it never itself writes to `page_contents`,
`page_versions`, `recovery_drafts`, or `updated_at`. Verified by
`e2e/pageMetrics.spec.ts`'s "does not affect the save-status
indicator's own transitions" test.

## Placement and Modes

Rendered in the editor's top row, next to the table-of-contents
toggle, page-width toggle, and save-status indicator — so it already
respects font size, content position, and page width the same way
those existing controls do (it's part of the same row, not a
separately positioned element). Remains visible and accurate during
Reading Mode (still derived from the real document, which doesn't
change just because editing is disabled).

## Testing

- `src/lib/editor/__tests__/pageMetrics.test.ts` — 18 Vitest unit
  tests: English and Turkish word counting (including
  apostrophe-joined Turkish forms), empty/whitespace-only text, the
  whitespace-split fallback exercised both by removing
  `Intl.Segmenter` and by making it throw, character counting, reading
  time estimation (including the "at least 1 minute" floor and a
  multi-minute case), attachment/audio/whiteboard counting including
  nested blocks, and confirming an attachment block's own UUID never
  contributes to word/character counts.
- `e2e/pageMetrics.spec.ts` — 8 Playwright tests: zero-state, live
  word/character updates while typing, Turkish text counted correctly,
  the reading-time floor, an inserted image counted as an attachment,
  no interference with the save-status indicator, visibility during
  Reading Mode, and a no-external-network-requests audit.
