import type { MouseEvent as ReactMouseEvent } from "react";
import { ChevronRight, FileText, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useUiStore } from "../../state/uiStore";
import { useCreatePage } from "../../hooks/useCreatePage";
import type { PageTreeNode } from "../../domain/page";

export interface PageTreeItemProps {
  node: PageTreeNode;
  depth: number;
  activePageId: string | undefined;
}

export function PageTreeItem({ node, depth, activePageId }: PageTreeItemProps) {
  const navigate = useNavigate();
  const isExpanded = useUiStore((s) => s.expandedPageIds.has(node.id));
  const togglePageExpanded = useUiStore((s) => s.togglePageExpanded);
  const { createChildPage, isCreating, error } = useCreatePage();

  const hasChildren = node.children.length > 0;
  const isActive = node.id === activePageId;
  const title = node.title.trim().length > 0 ? node.title : "Untitled";

  function goToPage() {
    navigate(`/page/${node.id}`);
  }

  async function handleAddChild(event: ReactMouseEvent) {
    event.stopPropagation();
    const child = await createChildPage(node.id);
    if (child) navigate(`/page/${child.id}`);
  }

  return (
    <li role="none">
      <div
        role="treeitem"
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-selected={isActive}
        tabIndex={0}
        onClick={goToPage}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            goToPage();
          }
        }}
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
        className={`group flex h-8 cursor-pointer items-center gap-1 rounded-md pr-1 text-sm
          transition-colors hover:bg-muted
          ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`}
      >
        <button
          type="button"
          aria-label={hasChildren ? (isExpanded ? `Collapse ${title}` : `Expand ${title}`) : undefined}
          tabIndex={hasChildren ? 0 : -1}
          onClick={(event) => {
            event.stopPropagation();
            if (hasChildren) togglePageExpanded(node.id);
          }}
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded
            text-muted-foreground hover:bg-muted
            ${hasChildren ? "" : "invisible"}`}
        >
          <ChevronRight
            aria-hidden="true"
            size={14}
            className={`transition-transform ${isExpanded ? "rotate-90" : ""}`}
          />
        </button>

        <FileText aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />

        <span className="min-w-0 flex-1 truncate">{title}</span>

        <button
          type="button"
          aria-label={`New page inside ${title}`}
          disabled={isCreating}
          onClick={handleAddChild}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground
            opacity-0 hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100
            disabled:pointer-events-none disabled:opacity-50"
        >
          <Plus aria-hidden="true" size={14} />
        </button>
      </div>

      {error && (
        <p role="alert" style={{ paddingLeft: `${depth * 16 + 28}px` }} className="py-0.5 text-xs text-destructive">
          {error}
        </p>
      )}

      {hasChildren && isExpanded && (
        <ul role="group">
          {node.children.map((child) => (
            <PageTreeItem key={child.id} node={child} depth={depth + 1} activePageId={activePageId} />
          ))}
        </ul>
      )}
    </li>
  );
}
