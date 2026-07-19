import { forwardRef, type ReactNode } from "react";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import { PAGE_WIDTH_MAX_WIDTH_PX } from "../../settings/workspacePreferences";

/**
 * The single shared horizontal axis every part of a page (breadcrumb,
 * title, metadata, table-of-contents header, and the editor itself)
 * renders within — driven by the existing `pageWidth` preference (the
 * column's max width) and the `contentPosition` preference (centered
 * via `mx-auto`, or pinned left). Before this component existed, only
 * `BlockNoteEditor.tsx`'s own inner wrapper applied `pageWidth`, so the
 * breadcrumb/title/metadata above it always spanned the full available
 * width regardless of the editor's own column — see
 * docs/CONTENT_POSITIONING.md.
 *
 * `full` page width ignores `contentPosition` entirely (there is no
 * "left" vs "centered" distinction once the column fills the window).
 *
 * Forwards its ref to the outer element — `BlockNoteEditor.tsx` needs
 * direct DOM access to this exact node (to set the `spellcheck`
 * attribute on the contenteditable it contains), and forwarding avoids
 * an extra wrapping `<div>` around the editor purely for that purpose.
 */
export const PageContentColumn = forwardRef<HTMLDivElement, { children: ReactNode; className?: string }>(
  function PageContentColumn({ children, className = "" }, ref) {
    const pageWidth = useWorkspacePreferencesStore((s) => s.pageWidth);
    const contentPosition = useWorkspacePreferencesStore((s) => s.contentPosition);

    if (pageWidth === "full") {
      return (
        <div ref={ref} className={`w-full max-w-none px-8 ${className}`}>
          {children}
        </div>
      );
    }

    return (
      <div
        ref={ref}
        className={`w-full ${contentPosition === "centered" ? "mx-auto" : "mr-auto"} ${className}`}
        style={{ maxWidth: `${PAGE_WIDTH_MAX_WIDTH_PX[pageWidth]}px` }}
      >
        {children}
      </div>
    );
  },
);
