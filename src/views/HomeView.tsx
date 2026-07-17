import { useNavigate } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { useCreatePage } from "../hooks/useCreatePage";

/**
 * `/` — a neutral home state. Never auto-redirects to a page (would risk a
 * navigation loop if that page later becomes unavailable); the sidebar's
 * Recent/Favorites/Pages sections are the actual navigation surface.
 */
export function HomeView() {
  const { createRootPage, isCreating, error } = useCreatePage();
  const navigate = useNavigate();

  async function handleCreate() {
    const page = await createRootPage();
    if (page) navigate(`/page/${page.id}`);
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold text-foreground">Welcome to NexaNote</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Select a page from the sidebar, or create a new one to get started.
      </p>
      <Button onClick={handleCreate} disabled={isCreating}>
        {isCreating ? "Creating…" : "New page"}
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
