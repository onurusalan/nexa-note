import { Archive, FileStack, LayoutGrid, Plus, Settings, Trash2 } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { SidebarHeader } from "./SidebarHeader";
import { FavoritesSection } from "../sidebar/FavoritesSection";
import { RecentPagesSection } from "../sidebar/RecentPagesSection";
import { PageTree } from "../pageTree/PageTree";
import { SectionHeader } from "../ui/SectionHeader";
import { IconButton } from "../ui/IconButton";
import { ScrollArea } from "../ui/ScrollArea";
import { useWorkspacePreferencesStore } from "../../settings/workspacePreferencesStore";
import { useCreatePage } from "../../hooks/useCreatePage";

const EXPANDED_WIDTH = "w-64";
const COLLAPSED_WIDTH = "w-12";

export function Sidebar({ activePageId }: { activePageId: string | undefined }) {
  const collapsed = useWorkspacePreferencesStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkspacePreferencesStore((s) => s.toggleSidebarCollapsed);
  const { createRootPage, isCreating } = useCreatePage();
  const navigate = useNavigate();

  async function handleNewRootPage() {
    const page = await createRootPage();
    if (page) navigate(`/page/${page.id}`);
  }

  return (
    <nav
      aria-label="Page navigation"
      className={`nn-sidebar flex h-full shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground
        transition-[width] duration-150 ${collapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH}`}
    >
      <SidebarHeader collapsed={collapsed} onToggle={toggleSidebar} />

      {!collapsed && (
        <ScrollArea className="flex-1 px-2 py-2">
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Workspace
            </span>
            <IconButton label="New page" disabled={isCreating} onClick={handleNewRootPage}>
              <Plus aria-hidden="true" size={16} />
            </IconButton>
          </div>

          <div className="flex flex-col gap-4">
            <FavoritesSection />
            <RecentPagesSection />
            <div>
              <SectionHeader>Pages</SectionHeader>
              <PageTree activePageId={activePageId} />
            </div>
            <NavLink
              to="/whiteboards"
              className={({ isActive }) =>
                `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                 ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
              }
            >
              <LayoutGrid aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
              <span>Whiteboards</span>
            </NavLink>
            <NavLink
              to="/document-tools"
              className={({ isActive }) =>
                `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                 ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
              }
            >
              <FileStack aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
              <span>Document Tools</span>
            </NavLink>
            <NavLink
              to="/trash"
              className={({ isActive }) =>
                `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                 ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
              }
            >
              <Trash2 aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
              <span>Trash</span>
            </NavLink>
            <NavLink
              to="/backups"
              className={({ isActive }) =>
                `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                 ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
              }
            >
              <Archive aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
              <span>Backups</span>
            </NavLink>
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                 ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
              }
            >
              <Settings aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
              <span>Settings</span>
            </NavLink>
          </div>
        </ScrollArea>
      )}
    </nav>
  );
}
