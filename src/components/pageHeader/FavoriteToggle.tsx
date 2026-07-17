import { Star } from "lucide-react";
import { useIsFavorite } from "../../hooks/useIsFavorite";
import { useFavoriteToggle } from "../../hooks/useFavoriteToggle";
import { IconButton } from "../ui/IconButton";

export function FavoriteToggle({ pageId }: { pageId: string }) {
  const favoriteState = useIsFavorite(pageId);
  const { addFavorite, removeFavorite, isMutating } = useFavoriteToggle();

  const isFavorite = favoriteState.status === "success" && favoriteState.data;
  const isLoadingStatus = favoriteState.status === "loading";

  async function handleClick() {
    if (isFavorite) {
      await removeFavorite(pageId);
    } else {
      await addFavorite(pageId);
    }
  }

  return (
    <IconButton
      label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={isFavorite}
      disabled={isMutating || isLoadingStatus}
      onClick={handleClick}
    >
      <Star
        aria-hidden="true"
        size={16}
        className={isFavorite ? "fill-current text-accent" : undefined}
      />
    </IconButton>
  );
}
