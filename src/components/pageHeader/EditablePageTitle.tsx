import { useEffect, useRef, useState } from "react";
import { FileText, Pencil } from "lucide-react";
import { useRenamePage } from "../../hooks/useRenamePage";
import { useCurrentPageContext } from "../../app/CurrentPageContext";
import { IconButton } from "../ui/IconButton";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import type { Page } from "../../domain/page";

export interface EditablePageTitleProps {
  page: Page;
}

/**
 * Inline rename control. Keyboard/blur policy (documented and tested, per
 * docs/PHASE_1_PLAN.md "Rename interaction policy"):
 *
 * - **Enter** validates and saves.
 * - **Escape** cancels, reverting to the current persisted title.
 * - **Losing focus (blur) cancels**, same as Escape — chosen over
 *   "blur saves" because it's simpler to reason about and test (exactly
 *   one action saves: Enter) and never produces a surprise write from an
 *   incidental click elsewhere.
 *
 * A `suppressBlurCancelRef` guards against the browser firing a `blur`
 * event as a side effect of the input unmounting right after a successful
 * save (Enter → save → exit edit mode) being misinterpreted as a
 * user-initiated cancel that would revert the just-applied rename.
 */
export function EditablePageTitle({ page }: EditablePageTitleProps) {
  const { renamePage, isRenaming, error, clearError } = useRenamePage();
  const { setCurrentPageState } = useCurrentPageContext();
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(page.title);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressBlurCancelRef = useRef(false);
  const spellcheckEnabled = useWorkspacePreferencesStore((s) => s.spellcheckEnabled);

  useEffect(() => {
    if (!isEditing) setDraft(page.title);
  }, [page.title, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  function startEditing() {
    if (page.isTrashed) return;
    clearError();
    setDraft(page.title);
    setIsEditing(true);
  }

  function cancelEditing() {
    clearError();
    setDraft(page.title);
    setIsEditing(false);
  }

  async function submitRename() {
    suppressBlurCancelRef.current = true;
    const renamed = await renamePage(page.id, draft);
    if (renamed) {
      setCurrentPageState({ status: "ready", page: renamed });
      setIsEditing(false);
    }
    suppressBlurCancelRef.current = false;
  }

  function handleBlur() {
    if (suppressBlurCancelRef.current) return;
    cancelEditing();
  }

  const displayTitle = page.title.trim() || "Untitled";

  if (!isEditing) {
    return (
      <div className="flex items-center gap-2">
        <FileText aria-hidden="true" size={22} className="shrink-0 text-muted-foreground" />
        <h1 className="text-2xl font-semibold text-foreground">{displayTitle}</h1>
        {!page.isTrashed && (
          <IconButton label="Rename page" onClick={startEditing}>
            <Pencil aria-hidden="true" size={14} />
          </IconButton>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="page-title-input" className="sr-only">
        Page title
      </label>
      <input
        id="page-title-input"
        ref={inputRef}
        value={draft}
        disabled={isRenaming}
        spellCheck={spellcheckEnabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={handleBlur}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void submitRename();
          } else if (event.key === "Escape") {
            event.preventDefault();
            cancelEditing();
          }
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "page-title-error" : undefined}
        className="w-full max-w-md border-b border-accent bg-transparent text-2xl font-semibold
          text-foreground outline-none disabled:opacity-60"
      />
      {error && (
        <p id="page-title-error" role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
