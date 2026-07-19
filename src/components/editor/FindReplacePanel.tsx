import { ChevronDown, ChevronUp, X } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { Button } from "../ui/Button";
import type { UseFindReplaceResult } from "../../hooks/useFindReplace";

/**
 * A floating find/replace bar, scoped to the current page's editor —
 * not the global search planned for a later phase. See
 * docs/FIND_AND_REPLACE.md.
 */
export function FindReplacePanel({
  state,
  editable,
}: {
  state: UseFindReplaceResult;
  /** Disabled in Reading Mode / history preview — find/highlight still works, replace does not. See docs/FIND_AND_REPLACE.md "Replace Behavior". */
  editable: boolean;
}) {
  if (!state.open) return null;

  const hasMatches = state.matchCount > 0;
  const currentLabel = hasMatches ? `${state.currentIndex + 1} of ${state.matchCount}` : "No results";

  return (
    <div
      role="search"
      aria-label="Find and replace"
      className="absolute right-4 top-2 z-30 flex w-96 flex-col gap-2 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          if (event.shiftKey) state.goToPrevious();
          else state.goToNext();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          state.closePanel();
        }
      }}
    >
      <div className="flex items-center gap-2">
        <input
          type="text"
          autoFocus
          value={state.query}
          onChange={(event) => state.setQuery(event.target.value)}
          placeholder="Find in page"
          aria-label="Find"
          className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-sm"
        />
        <span className="w-20 shrink-0 text-right text-xs text-muted-foreground" aria-live="polite">
          {currentLabel}
        </span>
        <IconButton label="Previous match" onClick={state.goToPrevious} disabled={!hasMatches}>
          <ChevronUp aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Next match" onClick={state.goToNext} disabled={!hasMatches}>
          <ChevronDown aria-hidden="true" size={16} />
        </IconButton>
        <IconButton label="Close find and replace" onClick={state.closePanel}>
          <X aria-hidden="true" size={16} />
        </IconButton>
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={state.caseSensitive}
            onChange={(event) => state.setCaseSensitive(event.target.checked)}
          />
          Case-sensitive
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={state.wholeWord}
            onChange={(event) => state.setWholeWord(event.target.checked)}
          />
          Whole word
        </label>
      </div>

      {editable && (
        <div className="flex items-center gap-2 border-t border-border pt-2">
          <input
            type="text"
            value={state.replaceText}
            onChange={(event) => state.setReplaceText(event.target.value)}
            placeholder="Replace with"
            aria-label="Replace with"
            className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-sm"
          />
          <Button size="sm" variant="secondary" onClick={state.replaceCurrent} disabled={!hasMatches}>
            Replace
          </Button>
          <Button size="sm" variant="secondary" onClick={state.replaceAll} disabled={!hasMatches}>
            Replace all
          </Button>
        </div>
      )}
      {!editable && (
        <p className="border-t border-border pt-2 text-xs text-muted-foreground">
          Replace is unavailable while reading.
        </p>
      )}
    </div>
  );
}
