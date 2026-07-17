export interface LoadingStateProps {
  label?: string;
}

/** Small, inline loading indicator for local operations — not a full-screen spinner. */
export function LoadingState({ label = "Loading…" }: LoadingStateProps) {
  return (
    <div role="status" className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-muted-foreground"
      />
      <span>{label}</span>
    </div>
  );
}
