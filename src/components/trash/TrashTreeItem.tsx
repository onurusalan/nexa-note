import { useState } from "react";
import { ChevronRight, FileText, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useRestorePage } from "../../hooks/useRestorePage";
import { IconButton } from "../ui/IconButton";
import type { TrashTreeNode } from "../../lib/pageTreeUtils";

export interface TrashTreeItemProps {
  node: TrashTreeNode;
  depth: number;
  /** Original parent's current title, only meaningful for depth-0 (root) items whose parent still exists and is active. */
  originalParentName?: string;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function TrashTreeItem({ node, depth, originalParentName }: TrashTreeItemProps) {
  const [expanded, setExpanded] = useState(true);
  const { restorePage, isRestoring, error } = useRestorePage();
  const navigate = useNavigate();

  const hasChildren = node.children.length > 0;
  const title = node.page.title.trim() || "Untitled";

  async function handleRestore() {
    const restored = await restorePage(node.page.id);
    if (restored) navigate(`/page/${restored.id}`);
  }

  return (
    <li role="none">
      <div
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
        className="flex h-9 items-center gap-1.5 rounded-md pr-2 text-sm text-foreground/90"
      >
        <button
          type="button"
          aria-label={hasChildren ? (expanded ? `Collapse ${title}` : `Expand ${title}`) : undefined}
          tabIndex={hasChildren ? 0 : -1}
          onClick={() => setExpanded((value) => !value)}
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground
            hover:bg-muted ${hasChildren ? "" : "invisible"}`}
        >
          <ChevronRight
            aria-hidden="true"
            size={14}
            className={`transition-transform ${expanded ? "rotate-90" : ""}`}
          />
        </button>

        <FileText aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />

        <span className="min-w-0 flex-1 truncate">
          {title}
          {originalParentName && (
            <span className="ml-2 text-xs text-muted-foreground">was in {originalParentName}</span>
          )}
        </span>

        {node.page.trashedAt && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {formatDate(node.page.trashedAt)}
          </span>
        )}

        <IconButton label={`Restore ${title}`} disabled={isRestoring} onClick={handleRestore}>
          <RotateCcw aria-hidden="true" size={14} />
        </IconButton>
      </div>

      {error && (
        <p
          role="alert"
          style={{ paddingLeft: `${depth * 16 + 28}px` }}
          className="py-0.5 text-xs text-destructive"
        >
          {error}
        </p>
      )}

      {hasChildren && expanded && (
        <ul role="group">
          {node.children.map((child) => (
            <TrashTreeItem key={child.page.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
