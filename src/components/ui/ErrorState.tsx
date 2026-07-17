import { Button } from "./Button";

export interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
}

/**
 * User-facing error surface. `message` must already be a safe, mapped
 * string (see `src/lib/errorMessages.ts`) — never raw SQL/stack text.
 * `role="alert"` so assistive tech announces it without extra wiring.
 */
export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 py-6 text-center">
      <p className="text-sm text-destructive">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
