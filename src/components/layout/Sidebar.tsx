import { Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { SidebarHeader } from "./SidebarHeader";
import { FavoritesSection } from "../sidebar/FavoritesSection";
import { RecentPagesSection } from "../sidebar/RecentPagesSection";
import { PageTree } from "../pageTree/PageTree";
import { SectionHeader } from "../ui/SectionHeader";
import { IconButton } from "../ui/IconButton";
import { ScrollArea } from "../ui/ScrollArea";
import { useUiStore } from "../../state/uiStore";
import { useCreatePage } from "../../hooks/useCreatePage";

const EXPANDED_WIDTH = "w-64";
const COLLAPSED_WIDTH = "w-12";

export function Sidebar({ activePageId }: { activePageId: string | undefined }) {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const { createRootPage, isCreating } = useCreatePage();
  const navigate = useNavigate();

  async function handleNewRootPage() {
    const page = await createRootPage();
    if (page) navigate(`/page/${page.id}`);
  }

  return (
    <nav
      aria-label="Page navigation"
      className={`flex h-full shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground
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
          </div>
        </ScrollArea>
      )}
    </nav>
  );
}
