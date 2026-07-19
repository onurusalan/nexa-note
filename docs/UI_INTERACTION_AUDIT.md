# NexaNote UI Interaction Audit

An audit of every dialog, sheet, popover, and menu-like surface in the
app, run before any visually new feature work, per this session's
explicit priority ordering.

## Method

1. **Static read** of every overlay-shaped component: `SidePanel.tsx`,
   `ConfirmationDialog.tsx`, `FeedbackRegion.tsx` (toast), `Tooltip.tsx`
   — checked for portal usage, `z-index` values, focus trap/return,
   Escape handling, backdrop-click behavior, and (specifically) whether
   any ancestor in the render tree applies a CSS `transform`/`filter`/
   `perspective`/`will-change`, which would break `position: fixed`
   descendants by creating a new containing block — a very common real
   cause of "popup appears in the wrong place" bugs.
2. **grep audit** for any custom dropdown/popover/context-menu
   component (none exist in this codebase outside BlockNote's own
   built-in slash menu and drag-handle menu, both third-party and
   already covered by existing Playwright specs).
3. **Empirical**: ran every existing Playwright spec that opens/closes
   an overlay (settings, version history, backups, recovery banner,
   slash menu, table, toolbar, and — new this session — the
   transcription panel) against real WebKit. All passed both before and
   after this session's changes.

## Findings

**No structural bug was found** in `SidePanel`/`ConfirmationDialog`
(the app's only two real modal-style overlays, used by version
history, backups, settings' destructive confirmations, and the
recovery banner):

- Both use `position: fixed` at the standard `z-50` layer.
- Neither is rendered under any ancestor with `transform`/`filter`/
  `will-change`/`perspective` — verified via a full grep of
  `src/app`, `src/views`, `src/components/layout`, and `App.css`.
  (Had one existed, it would break `fixed` positioning for every
  descendant dialog — a classic, easy-to-hit CSS bug this session
  specifically checked for and ruled out.)
- Both implement a real focus trap (Tab/Shift+Tab wrapping within the
  panel), Escape-to-close, backdrop-click-to-close (guarded so a click
  *inside* the panel doesn't propagate to the backdrop), and focus
  return to the triggering element on close.
- `Tooltip.tsx` exists but is **unused anywhere in the codebase** — not
  a bug (nothing renders incorrectly because of it), just dead code,
  noted here rather than silently left.

**No custom dropdown/popover/context-menu component exists at all** —
every attachment block (audio/PDF/file) exposes its actions as
always-visible individual icon buttons rather than an overflow menu, and
the only genuine "menu" surfaces are BlockNote's own built-in slash menu
and block drag-handle menu (third-party, from `@blocknote/react`),
already covered by `e2e/slashMenu.spec.ts` and
`e2e/blockInteractions.spec.ts`'s "block side menu opens a menu" test.

**Settings has no tab pattern** — it is a single flat scrollable page,
not a tabbed interface, so there is no tab-selection/ARIA-relationship
bug surface to audit there.

## The Real, Confirmed Bug Was in a Different Category

The user's Problem 2 report (concatenated PDF card text/actions) was
initially filed under "UI is broken," but static analysis of
`pdfBlock.tsx`/`genericFileBlock.tsx` found the actual root cause was
**not** an overlay/positioning bug at all — it was that these two
components' custom class names (`nn-pdf-card`, `nn-file-card`, etc.)
had **zero corresponding CSS anywhere in the codebase**, so every
title/metadata/action rendered with browser-default (i.e., no) layout.
See `docs/ATTACHMENT_BLOCK_DESIGN.md` for the full fix — this is
covered there, not here, since it's a styling defect, not an
interaction-reliability one.

## Conclusion

No fix was required in this audit's own scope (overlay
open/close/positioning reliability) — the two real modal components
were already structurally sound, and empirical Playwright coverage
(83 tests across every overlay-using view, unchanged pass rate before
and after this session) supports that conclusion. Time was redirected
to the concretely diagnosed, higher-impact attachment-card styling bug
instead of speculatively "fixing" overlay code that audited clean.

If a future session finds a real overlay positioning bug, the first
thing to check is exactly the transform/filter/will-change-on-an-
ancestor pattern described above — it was the leading hypothesis this
session ruled out, and remains the most likely real cause if one is
ever found.
