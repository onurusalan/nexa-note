import { useCallback, useState } from "react";
import { computePageMetrics, type PageMetrics } from "../lib/editor/pageMetrics";
import type { EditorBlock } from "../domain/pageContent";

export interface UsePageMetricsResult {
  metrics: PageMetrics;
  /** Call from the editor's `onChange`, alongside the autosave/recovery/table-of-contents notifiers. */
  notifyChange: (blocks: EditorBlock[]) => void;
}

/**
 * Owns derived, session-only word/character/reading-time/attachment
 * counts for one mounted editor. Never reads or writes page content,
 * autosave state, versions, or `updated_at` — see
 * docs/PAGE_METRICS.md.
 */
export function usePageMetrics(initialBlocks: EditorBlock[]): UsePageMetricsResult {
  const [metrics, setMetrics] = useState<PageMetrics>(() => computePageMetrics(initialBlocks));

  const notifyChange = useCallback((blocks: EditorBlock[]) => {
    setMetrics(computePageMetrics(blocks));
  }, []);

  return { metrics, notifyChange };
}
