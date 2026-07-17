import { Clock } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useRecentPages } from "../../hooks/useRecentPages";
import { SectionHeader } from "../ui/SectionHeader";
import { LoadingState } from "../ui/LoadingState";
import { ErrorState } from "../ui/ErrorState";

export function RecentPagesSection() {
  const state = useRecentPages();

  return (
    <section aria-label="Recent">
      <SectionHeader>Recent</SectionHeader>
      {state.status === "loading" && <LoadingState label="Loading recent pages…" />}
      {state.status === "error" && <ErrorState message={state.message} />}
      {state.status === "success" && state.data.length === 0 && (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          Pages you open will show up here.
        </p>
      )}
      {state.status === "success" && state.data.length > 0 && (
        <ul>
          {state.data.map((page) => (
            <li key={page.id}>
              <NavLink
                to={`/page/${page.id}`}
                className={({ isActive }) =>
                  `flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted
                   ${isActive ? "bg-muted font-medium text-foreground" : "text-foreground/90"}`
                }
              >
                <Clock aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  {page.title.trim() || "Untitled"}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
