import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Grid2x2, Maximize, Minimize, X } from "lucide-react";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { IconButton } from "../ui/IconButton";
import type { PresentationFrameLike, PresentationPlan, PresentationSlide } from "../../lib/whiteboard/presentationPlan";
import type { PresentationTransitionMode } from "../../lib/whiteboard/presentationPreferences";
import { frameSlideBounds, interpolatePresentationViewport, resolveTransitionDurationMs, type PresentationBounds, type PresentationViewportTarget } from "../../lib/whiteboard/presentationViewportMath";

export interface WhiteboardPresentationProps {
  plan: PresentationPlan;
  startSlideKey: string;
  transitionMode: PresentationTransitionMode;
  api: ExcalidrawImperativeAPI;
  /** A single frozen snapshot taken the moment presentation started — frame bounds and full-scene bounds are computed from this, never re-read live, since the scene cannot change during a read-only session anyway. */
  elements: readonly NonDeletedExcalidrawElement[];
  /**
   * The selection as of the moment the caller opened the presentation
   * setup panel — captured from a reactively-tracked ref, never a
   * fresh `api.getAppState()` read, for the same reason
   * `WhiteboardCanvas.tsx`'s `onSelectionChange` doc comment already
   * explains: the very click that opens setup (a DOM button outside
   * the canvas) can itself clear Excalidraw's live selection before a
   * later fresh API read would ever see it. This is what gets
   * restored on exit, not whatever `api.getAppState()` happens to
   * report once this component has already mounted.
   */
  originalSelectedElementIds: Readonly<Record<string, boolean>>;
  /** The shared wrapper (canvas + this overlay together) — fullscreen is requested on this, never on the overlay alone, so the live canvas is actually included in the fullscreen view. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Called once, at the end of exit, with the selection to restore —
   * filtered to ids that still exist, ready to feed straight into
   * `updateScene`. The caller must apply it only *after* re-rendering
   * with `viewModeEnabled` back to `false` (Excalidraw's view mode
   * silently ignores a populated `selectedElementIds`; see
   * `performExit`'s doc comment) — a `useEffect` keyed off this
   * component having unmounted is the natural place, since React
   * flushes this child's own effects before the parent's on the same
   * commit.
   */
  onExit: (selectionToRestore: Readonly<Record<string, boolean>>) => void;
}

// Reserved space for the bottom HUD bar, in scene-viewport pixels —
// kept as a plain constant (rather than a measured DOM height) so
// slide-fit calculations stay deterministic and don't depend on font
// metrics or a post-layout measurement pass.
const HUD_HEIGHT_PX = 64;

interface OriginalViewportState {
  scrollX: number;
  scrollY: number;
  zoom: number;
  selectedElementIds: Readonly<Record<string, boolean>>;
  selectedGroupIds: Readonly<Record<string, boolean>>;
  activeTool: AppState["activeTool"];
}

function usesPrefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Phase 12 — the live presentation session: navigates the *existing*
 * Excalidraw viewport (never a second editor, never a static image)
 * through a `PresentationPlan`'s slides, with keyboard/HUD navigation,
 * an optional slide navigator, fullscreen, and exact restoration of
 * the original viewport/selection/tool on exit. Read-only editing is
 * enforced by the caller passing `viewModeEnabled` to the same
 * `<Excalidraw>` instance this component navigates — never a second
 * editor, an overlay, or `pointer-events: none` — see
 * `WhiteboardEditorView.tsx` and docs/WHITEBOARD_PRESENTATION_MODE.md
 * "Read-only guarantee".
 */
export function WhiteboardPresentation({
  plan,
  startSlideKey,
  transitionMode,
  api,
  elements,
  originalSelectedElementIds,
  containerRef,
  onExit,
}: WhiteboardPresentationProps) {
  const initialIndex = Math.max(
    0,
    plan.slides.findIndex((s) => s.key === startSlideKey),
  );
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const currentIndexRef = useRef(initialIndex);
  const [hudVisible, setHudVisible] = useState(true);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenUnsupported, setFullscreenUnsupported] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const requestTokenRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const fullscreenOwnedRef = useRef(false);
  const mountedRef = useRef(true);
  const originalRef = useRef<OriginalViewportState | null>(null);
  const fullSceneBoundsRef = useRef<PresentationBounds | null | undefined>(undefined);

  const frameById = useMemo(() => {
    const map = new Map<string, PresentationFrameLike>();
    for (const el of elements) {
      if (el.type === "frame") map.set(el.id, el as unknown as PresentationFrameLike);
    }
    return map;
  }, [elements]);

  async function resolveSlideBounds(slide: PresentationSlide): Promise<PresentationBounds | null> {
    if (slide.source === "frame" && slide.frameId) {
      const frame = frameById.get(slide.frameId);
      return frame ? frameSlideBounds(frame) : null;
    }
    if (fullSceneBoundsRef.current !== undefined) return fullSceneBoundsRef.current;
    const { computeFullSceneBounds } = await import("../../lib/whiteboard/presentationViewport");
    const bounds = computeFullSceneBounds(elements as never);
    fullSceneBoundsRef.current = bounds;
    return bounds;
  }

  async function goToSlideIndex(rawIndex: number, options?: { instant?: boolean }) {
    if (plan.slides.length === 0) return;
    const clamped = Math.max(0, Math.min(plan.slides.length - 1, rawIndex));
    const slide = plan.slides[clamped];
    const token = (requestTokenRef.current += 1);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setCurrentIndex(clamped);
    currentIndexRef.current = clamped;

    const bounds = await resolveSlideBounds(slide);
    if (token !== requestTokenRef.current || !mountedRef.current) return;
    if (!bounds) return;

    const [{ calculatePresentationViewport }, { CaptureUpdateAction }] = await Promise.all([
      import("../../lib/whiteboard/presentationViewport"),
      import("@excalidraw/excalidraw"),
    ]);
    if (token !== requestTokenRef.current || !mountedRef.current) return;

    const appStateNow = api.getAppState();
    const target = calculatePresentationViewport({
      bounds,
      appState: appStateNow,
      hudSafeArea: { top: 0, right: 0, bottom: hudVisible ? HUD_HEIGHT_PX : 0, left: 0 },
    });

    function commit(t: PresentationViewportTarget) {
      api.updateScene({
        appState: { scrollX: t.scrollX, scrollY: t.scrollY, zoom: { value: t.zoom } as never },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }

    const duration = options?.instant ? 0 : resolveTransitionDurationMs(transitionMode, usesPrefersReducedMotion());
    if (duration === 0) {
      commit(target);
      setAnnouncement(`Slide ${clamped + 1} of ${plan.slides.length}: ${slide.title}`);
      return;
    }

    const from: PresentationViewportTarget = { scrollX: appStateNow.scrollX, scrollY: appStateNow.scrollY, zoom: appStateNow.zoom.value };
    const start = performance.now();
    const step = (now: number) => {
      if (token !== requestTokenRef.current || !mountedRef.current) return;
      const t = Math.min(1, (now - start) / duration);
      commit(interpolatePresentationViewport(from, target, t));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        setAnnouncement(`Slide ${clamped + 1} of ${plan.slides.length}: ${slide.title}`);
      }
    };
    rafRef.current = requestAnimationFrame(step);
  }

  // Capture the original viewport/selection/tool exactly once, before
  // the first slide navigation ever moves anything — restored verbatim
  // on exit. Deliberately not in the same effect as slide 1's
  // navigation below (capture must always run first, synchronously
  // relative to mount, not race the async slide-bounds resolution).
  useEffect(() => {
    const appState = api.getAppState();
    originalRef.current = {
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom.value,
      selectedElementIds: originalSelectedElementIds,
      selectedGroupIds: appState.selectedGroupIds,
      activeTool: appState.activeTool,
    };
    void (async () => {
      const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      if (!mountedRef.current) return;
      // Presenting shows exactly the slide content — no lingering
      // selection highlight from whatever was selected before entering.
      api.updateScene({ appState: { selectedElementIds: {} }, captureUpdate: CaptureUpdateAction.NEVER });
      void goToSlideIndex(initialIndex, { instant: true });
    })();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    function handleFullscreenChange() {
      const active = document.fullscreenElement === containerRef.current;
      setIsFullscreen(active);
      if (!active) fullscreenOwnedRef.current = false;
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, [containerRef]);

  useEffect(() => {
    function handleResize() {
      // Refit the *current* slide — never changes which slide is showing.
      void goToSlideIndex(currentIndexRef.current, { instant: true });
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  async function performExit() {
    const token = (requestTokenRef.current += 1);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (fullscreenOwnedRef.current && document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Best-effort — an already-detached/rejected fullscreen exit must never block restoring the editor.
      }
    }
    if (token !== requestTokenRef.current) return; // superseded by a later exit request
    const original = originalRef.current;
    if (original) {
      const { CaptureUpdateAction } = await import("@excalidraw/excalidraw");
      // Scroll/zoom/tool restore fine here, but NOT `selectedElementIds`
      // — Excalidraw's own view mode silently ignores any attempt to
      // populate selection while `viewModeEnabled` is still `true`
      // (empirically verified: it accepts clearing to `{}` but not
      // setting real ids). `viewModeEnabled` only flips back to
      // `false` once the caller's own state update (triggered by
      // `onExit()` below) re-renders with it off, so the actual
      // selection restore is handed back to the caller to apply
      // *after* that happens — see `onExit`'s doc comment.
      api.updateScene({
        appState: {
          scrollX: original.scrollX,
          scrollY: original.scrollY,
          zoom: { value: original.zoom } as never,
          selectedGroupIds: original.selectedGroupIds,
          activeTool: original.activeTool,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      const liveIds = new Set(api.getSceneElements().map((el) => el.id));
      const filteredSelection: Record<string, true> = {};
      for (const [id, value] of Object.entries(original.selectedElementIds)) {
        if (value && liveIds.has(id)) filteredSelection[id] = true;
      }
      onExit(filteredSelection);
      return;
    }
    onExit({});
  }

  async function toggleFullscreen() {
    if (isFullscreen) {
      if (fullscreenOwnedRef.current) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
      return;
    }
    const container = containerRef.current;
    if (!container || !document.fullscreenEnabled) {
      setFullscreenUnsupported(true);
      return;
    }
    try {
      await container.requestFullscreen();
      fullscreenOwnedRef.current = true;
    } catch {
      setFullscreenUnsupported(true);
    }
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && target.closest("input, textarea, select, [contenteditable='true']")) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (navigatorOpen) {
          setNavigatorOpen(false);
          return;
        }
        void performExit();
        return;
      }
      if (event.key === " " && event.shiftKey) {
        event.preventDefault();
        void goToSlideIndex(currentIndexRef.current - 1);
        return;
      }
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
        case "PageDown":
        case " ":
          event.preventDefault();
          void goToSlideIndex(currentIndexRef.current + 1);
          return;
        case "ArrowLeft":
        case "ArrowUp":
        case "PageUp":
          event.preventDefault();
          void goToSlideIndex(currentIndexRef.current - 1);
          return;
        case "Home":
          event.preventDefault();
          void goToSlideIndex(0);
          return;
        case "End":
          event.preventDefault();
          void goToSlideIndex(plan.slides.length - 1);
          return;
        case "f":
        case "F":
          event.preventDefault();
          void toggleFullscreen();
          return;
        case "h":
        case "H":
          event.preventDefault();
          setHudVisible((v) => !v);
          return;
        case "g":
        case "G":
          event.preventDefault();
          setNavigatorOpen((v) => !v);
          return;
        case "Delete":
        case "Backspace":
          // Editing is already blocked by Excalidraw's own view mode
          // (see docs/WHITEBOARD_PRESENTATION_MODE.md "Read-only
          // guarantee") — this is purely defensive: an unhandled
          // Backspace with focus outside an editable element falls
          // through to the *browser's* default "navigate back"
          // behavior in some engines, which would tear down the whole
          // presentation (and the editor underneath it) instead of
          // safely doing nothing.
          event.preventDefault();
          return;
        default:
          return;
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [navigatorOpen, hudVisible]);

  const slide = plan.slides[currentIndex];
  if (!slide) return null;

  return (
    <div
      role="region"
      aria-label="Whiteboard presentation"
      data-testid="whiteboard-presentation"
      data-slide-index={currentIndex}
      data-slide-key={slide.key}
      data-total-slides={plan.slides.length}
      data-fullscreen={isFullscreen}
      className="pointer-events-none absolute inset-0 z-40"
    >
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {hudVisible && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-2 backdrop-blur">
          <div className="flex items-center gap-1.5">
            <IconButton label="Previous slide" disabled={currentIndex === 0} onClick={() => void goToSlideIndex(currentIndex - 1)}>
              <ChevronLeft aria-hidden="true" size={18} />
            </IconButton>
            <IconButton
              label="Next slide"
              disabled={currentIndex === plan.slides.length - 1}
              onClick={() => void goToSlideIndex(currentIndex + 1)}
            >
              <ChevronRight aria-hidden="true" size={18} />
            </IconButton>
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2 text-sm text-foreground">
            <span className="truncate font-medium">{slide.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground" role="status">
              {currentIndex + 1} / {plan.slides.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <IconButton label="Slide navigator" active={navigatorOpen} onClick={() => setNavigatorOpen((v) => !v)}>
              <Grid2x2 aria-hidden="true" size={16} />
            </IconButton>
            <IconButton
              label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={() => void toggleFullscreen()}
              disabled={fullscreenUnsupported}
            >
              {isFullscreen ? <Minimize aria-hidden="true" size={16} /> : <Maximize aria-hidden="true" size={16} />}
            </IconButton>
            <IconButton label="Exit presentation" onClick={() => void performExit()}>
              <X aria-hidden="true" size={16} />
            </IconButton>
          </div>
        </div>
      )}

      {navigatorOpen && (
        <div
          role="dialog"
          aria-label="Slide navigator"
          className="pointer-events-auto absolute inset-x-0 bottom-14 max-h-[40vh] overflow-y-auto border-t border-border bg-background/95 p-2 backdrop-blur"
        >
          <ol className="flex flex-wrap gap-2" aria-label="Slides">
            {plan.slides.map((s, index) => (
              <li key={s.key}>
                <button
                  type="button"
                  aria-current={index === currentIndex}
                  onClick={() => {
                    void goToSlideIndex(index);
                    setNavigatorOpen(false);
                  }}
                  className={`flex w-28 flex-col items-start gap-1 rounded-md border p-1.5 text-left text-xs hover:bg-muted ${
                    index === currentIndex ? "border-accent" : "border-border"
                  }`}
                >
                  <span className="truncate w-full font-medium text-foreground">{s.title}</span>
                  <span className="text-muted-foreground">{index + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      {!hudVisible && (
        <IconButton
          label="Show presentation controls"
          onClick={() => setHudVisible(true)}
          className="pointer-events-auto absolute bottom-3 right-3 bg-background/90"
        >
          <Grid2x2 aria-hidden="true" size={16} />
        </IconButton>
      )}
    </div>
  );
}
