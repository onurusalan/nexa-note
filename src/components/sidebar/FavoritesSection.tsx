import { Star } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useFavorites } from "../../hooks/useFavorites";
import { SectionHeader } from "../ui/SectionHeader";
import { LoadingState } from "../ui/LoadingState";
import { ErrorState } from "../ui/ErrorState";

/** Read-only in Phase 1B: no favorite/unfavorite controls are exposed here. */
export function FavoritesSection() {
  const state = useFavorites();

  return (
    <section aria-label="Favorites">
      <SectionHeader>Favorites</SectionHeader>
      {state.status === "loading" && <LoadingState label="Loading favorites…" />}
      {state.status === "error" && <ErrorState message={state.message} />}
      {state.status === "success" && state.data.length === 0 && (
        <p className="px-2 py-1 text-xs text-muted-foreground">No favorites yet.</p>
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
                <Star aria-hidden="true" size={14} className="shrink-0 text-muted-foreground" />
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
