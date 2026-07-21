import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ImageOff, Play } from "lucide-react";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import {
  buildDefaultFrameOrder,
  buildPresentationPlan,
  recommendedIncludeOverview,
  resolveFrameOrder,
  resolveStartSlideKey,
  type PresentationFrameLike,
  type PresentationPlan,
  type PresentationSlide,
} from "../../lib/whiteboard/presentationPlan";
import {
  readPresentationPreferences,
  sanitizePresentationPreferences,
  writePresentationPreferences,
  type PresentationTransitionMode,
} from "../../lib/whiteboard/presentationPreferences";

export interface StartPresentationRequest {
  plan: PresentationPlan;
  startSlideKey: string;
  transitionMode: PresentationTransitionMode;
}

export interface PresentationSetupPanelProps {
  open: boolean;
  whiteboardId: string;
  whiteboardTitle: string;
  elements: readonly NonDeletedExcalidrawElement[];
  /** `null` before the live Excalidraw API has ever been ready — the panel never actually renders in that state (`open` is only ever set `true` after a real snapshot exists), but the prop stays nullable so callers don't need a throwaway placeholder `AppState`. */
  appState: AppState | null;
  files: BinaryFiles;
  /** The frame id that was selected on canvas when the panel opened, if exactly one frame was selected — preselected as the start slide. */
  preferredStartFrameId: string | null;
  onClose: () => void;
  onStartPresentation: (request: StartPresentationRequest) => void;
}

/** Real, rendered slide thumbnail — lazily fetched from the shared session cache, never a live second editor. A failed or still-loading thumbnail falls back to a neutral placeholder, never a broken image, and never blocks the rest of the panel. */
function SlideThumbnailPreview({
  whiteboardId,
  elements,
  appState,
  files,
  slide,
}: {
  whiteboardId: string;
  elements: readonly NonDeletedExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
  slide: PresentationSlide;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setFailed(false);
    (async () => {
      try {
        const { getCachedPresentationSlideThumbnail } = await import("../../lib/whiteboard/presentationThumbnailCache");
        const result = await getCachedPresentationSlideThumbnail(whiteboardId, elements, appState, files, slide);
        if (cancelled) return;
        if (result) setDataUrl(result);
        else setFailed(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `elements`/`appState`/`files` are a single stable snapshot for
    // the panel's lifetime (see `WhiteboardEditorView`'s
    // `presentationSnapshotRef`) — only the slide identity actually
    // varies across renders of this component.
  }, [whiteboardId, slide.key]);

  if (dataUrl) {
    return <img src={dataUrl} alt="" className="h-12 w-20 rounded border border-border object-cover" />;
  }
  return (
    <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded border border-border bg-muted/40 text-muted-foreground">
      <ImageOff aria-hidden="true" size={16} />
      {failed && <span className="sr-only">Preview unavailable</span>}
    </div>
  );
}

/**
 * Phase 12 — the presentation setup panel: reviews the deterministic
 * default slide plan, lets the user toggle the board-overview slide,
 * reorder frame slides (keyboard-accessible move up/down — see
 * docs/WHITEBOARD_PRESENTATION_MODE.md "Reordering" for why this app
 * doesn't add a drag-and-drop dependency for this), choose a
 * transition mode and start slide, and launches the real presentation
 * session. Every option here is a lightweight, per-whiteboard
 * preference (`presentationPreferences.ts`) — never scene data, never
 * a scene mutation, never an autosave/revision/thumbnail write.
 *
 * `elements`/`appState`/`files` are a single frozen snapshot the
 * caller takes the moment this panel opens (the same "one stable
 * snapshot per dialog session" contract `WhiteboardExportDialog`
 * already established) — this component never reads the live
 * Excalidraw API itself.
 */
export function PresentationSetupPanel({
  open,
  whiteboardId,
  whiteboardTitle,
  elements,
  appState,
  files,
  preferredStartFrameId,
  onClose,
  onStartPresentation,
}: PresentationSetupPanelProps) {
  const frames = useMemo(
    () => elements.filter((el) => el.type === "frame") as unknown as PresentationFrameLike[],
    [elements],
  );
  const defaultOrder = useMemo(() => buildDefaultFrameOrder(frames), [frames]);

  const [includeOverview, setIncludeOverview] = useState(recommendedIncludeOverview(frames.length));
  const [transitionMode, setTransitionMode] = useState<PresentationTransitionMode>("smooth");
  const [frameOrder, setFrameOrder] = useState<string[]>(defaultOrder);
  const [startSlideKey, setStartSlideKey] = useState<string | null>(null);

  // Rebuilt fresh every time the panel opens — never carries stale
  // state from a previous whiteboard or a previous open/close cycle.
  useEffect(() => {
    if (!open) return;
    const liveFrameIds = new Set(frames.map((f) => f.id));
    const stored = sanitizePresentationPreferences(readPresentationPreferences(whiteboardId), liveFrameIds);
    const resolvedOverview = stored.includeOverview ?? recommendedIncludeOverview(frames.length);
    const resolvedOrder = resolveFrameOrder(defaultOrder, stored.customFrameOrder.length > 0 ? stored.customFrameOrder : null);
    setIncludeOverview(resolvedOverview);
    setTransitionMode(stored.transitionMode);
    setFrameOrder(resolvedOrder);
    const plan = buildPresentationPlan({ allElements: elements, frames, includeOverview: resolvedOverview, customFrameOrder: resolvedOrder });
    setStartSlideKey(resolveStartSlideKey(plan, preferredStartFrameId ?? stored.lastStartFrameId));
    // Intentionally re-runs only on `open`/`whiteboardId` — this is a
    // one-shot "hydrate from storage" effect, not a continuous sync;
    // subsequent user edits below manage their own state directly.
  }, [open, whiteboardId]);

  const plan = useMemo(
    () => buildPresentationPlan({ allElements: elements, frames, includeOverview, customFrameOrder: frameOrder }),
    [elements, frames, includeOverview, frameOrder],
  );

  if (!open || !appState) return null;

  function persistOrder(nextOrder: string[]) {
    setFrameOrder(nextOrder);
    writePresentationPreferences(whiteboardId, { customFrameOrder: nextOrder });
  }

  function handleToggleOverview(next: boolean) {
    setIncludeOverview(next);
    writePresentationPreferences(whiteboardId, { includeOverview: next });
  }

  function handleTransitionModeChange(next: PresentationTransitionMode) {
    setTransitionMode(next);
    writePresentationPreferences(whiteboardId, { transitionMode: next });
  }

  function moveFrame(frameId: string, direction: -1 | 1) {
    const index = frameOrder.indexOf(frameId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= frameOrder.length) return;
    const next = [...frameOrder];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    persistOrder(next);
  }

  function handleStart() {
    const isStartKeyValid = startSlideKey !== null && plan.slides.some((s) => s.key === startSlideKey);
    const finalStartKey = isStartKeyValid ? startSlideKey : (plan.slides[0]?.key ?? null);
    if (!finalStartKey) return;
    const startSlide = plan.slides.find((s) => s.key === finalStartKey);
    if (startSlide?.frameId) writePresentationPreferences(whiteboardId, { lastStartFrameId: startSlide.frameId });
    onStartPresentation({ plan, startSlideKey: finalStartKey, transitionMode });
  }

  const isEmpty = plan.slides.length === 0;
  const frameSlides = plan.slides.filter((s) => s.source === "frame");

  return (
    <SidePanel open={open} titleId="presentation-setup-title" title="Present whiteboard" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-sm font-medium text-foreground">{whiteboardTitle}</p>
          <p className="text-xs text-muted-foreground" role="status">
            {isEmpty ? "Nothing to present yet." : `${plan.slides.length} slide${plan.slides.length === 1 ? "" : "s"}`}
          </p>
        </div>

        {plan.isFrameless && (
          <p className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
            This whiteboard has no frames. The entire canvas will be presented as one slide.
          </p>
        )}

        {!plan.isFrameless && frameSlides.length > 0 && (
          <>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted">
              <input
                type="checkbox"
                checked={includeOverview}
                disabled={frameSlides.length < 2}
                onChange={(event) => handleToggleOverview(event.target.checked)}
              />
              Include board overview
            </label>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Slides</legend>
              <ol className="flex flex-col gap-1.5" aria-label="Presentation slides">
                {plan.slides.map((slide, index) => (
                  <li key={slide.key} className="flex items-center gap-2 rounded-md border border-border p-1.5">
                    <label className="flex flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="radio"
                        name="presentation-start-slide"
                        checked={startSlideKey === slide.key}
                        onChange={() => setStartSlideKey(slide.key)}
                        aria-label={`Start from ${slide.title}`}
                      />
                      <SlideThumbnailPreview whiteboardId={whiteboardId} elements={elements} appState={appState} files={files} slide={slide} />
                      <span className="truncate text-sm text-foreground">{slide.title}</span>
                    </label>
                    {slide.source === "frame" && (
                      <div className="flex shrink-0 gap-0.5">
                        <IconButton
                          label={`Move ${slide.title} up`}
                          disabled={frameSlides[0]?.key === slide.key}
                          onClick={() => moveFrame(slide.frameId!, -1)}
                        >
                          <ChevronUp aria-hidden="true" size={14} />
                        </IconButton>
                        <IconButton
                          label={`Move ${slide.title} down`}
                          disabled={frameSlides[frameSlides.length - 1]?.key === slide.key}
                          onClick={() => moveFrame(slide.frameId!, 1)}
                        >
                          <ChevronDown aria-hidden="true" size={14} />
                        </IconButton>
                      </div>
                    )}
                    <span className="sr-only">{index + 1}</span>
                  </li>
                ))}
              </ol>
            </fieldset>
          </>
        )}

        {plan.isFrameless && plan.slides.length === 1 && (
          <div className="flex items-center gap-2 rounded-md border border-border p-1.5">
            <SlideThumbnailPreview whiteboardId={whiteboardId} elements={elements} appState={appState} files={files} slide={plan.slides[0]} />
            <span className="text-sm text-foreground">{plan.slides[0].title}</span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="presentation-transition" className="text-xs font-medium text-muted-foreground">
            Transition
          </label>
          <select
            id="presentation-transition"
            value={transitionMode}
            onChange={(event) => handleTransitionModeChange(event.target.value as PresentationTransitionMode)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="smooth">Smooth</option>
            <option value="instant">Instant</option>
          </select>
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={isEmpty} onClick={handleStart}>
            <Play aria-hidden="true" size={14} />
            Start Presentation
          </Button>
        </div>
      </div>
    </SidePanel>
  );
}
