import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { Skeleton } from "../ui/Skeleton";

export interface TemplateThumbnailProps {
  templateId: string;
  sceneJson: string;
  alt: string;
  maxDimension: number;
  className?: string;
}

/**
 * A lazily-rendered, cached real scene thumbnail — never a generic
 * icon standing in for a scene that genuinely exists. Dynamically
 * imports `thumbnailCache.ts` (which transitively imports Excalidraw)
 * inside `useEffect` rather than statically, since this component is
 * reachable from `WhiteboardsHomeView` — an eagerly-loaded route. See
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 */
export function TemplateThumbnail({ templateId, sceneJson, alt, maxDimension, className = "" }: TemplateThumbnailProps) {
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setDataUrl(null);
    import("../../lib/whiteboard/thumbnailCache")
      .then(({ getCachedThumbnail }) => getCachedThumbnail(templateId, sceneJson, maxDimension))
      .then((result) => {
        if (cancelled) return;
        if (result) {
          setDataUrl(result);
          setState("ready");
        } else {
          setState("empty");
        }
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [templateId, sceneJson, maxDimension]);

  if (state === "loading") {
    return <Skeleton className={`h-full w-full ${className}`} aria-label={`Loading thumbnail for ${alt}`} />;
  }
  if (state === "ready" && dataUrl) {
    return <img src={dataUrl} alt={alt} loading="lazy" className={`h-full w-full object-contain ${className}`} />;
  }
  return (
    <div
      role="img"
      aria-label={`No preview available for ${alt}`}
      className={`flex h-full w-full items-center justify-center bg-muted text-muted-foreground ${className}`}
    >
      <ImageOff aria-hidden="true" size={24} />
    </div>
  );
}
