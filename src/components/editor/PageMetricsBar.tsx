import type { PageMetrics } from "../../lib/editor/pageMetrics";

function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/**
 * A compact, derived word/character/reading-time summary, plus
 * attachment/audio/whiteboard counts when the page has any. Never
 * stored, never affecting autosave/versions/`updated_at` — see
 * docs/PAGE_METRICS.md. Reading time is explicitly labeled as an
 * estimate (a fixed 200 words/minute average, not a measured or
 * personalized figure).
 */
export function PageMetricsBar({ metrics }: { metrics: PageMetrics }) {
  const parts = [
    pluralize(metrics.wordCount, "word"),
    pluralize(metrics.characterCount, "character"),
  ];
  if (metrics.wordCount > 0) {
    parts.push(`~${pluralize(metrics.readingTimeMinutes, "min")} read`);
  }
  if (metrics.attachmentCount > 0) parts.push(pluralize(metrics.attachmentCount, "attachment"));
  if (metrics.audioCount > 0) parts.push(pluralize(metrics.audioCount, "audio note"));
  if (metrics.whiteboardCount > 0) parts.push(pluralize(metrics.whiteboardCount, "whiteboard"));

  return (
    <p aria-label="Page metrics" className="text-xs text-muted-foreground">
      {parts.join(" · ")}
    </p>
  );
}
