import { Button } from "../components/ui/Button";

export function StartupInitializingScreen() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-background">
      <div role="status" className="flex flex-col items-center gap-3 text-center">
        <span
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-muted-foreground"
        />
        <p className="text-sm text-muted-foreground">Initializing local database…</p>
      </div>
    </div>
  );
}

export function StartupErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-background px-6">
      <div role="alert" className="flex max-w-sm flex-col items-center gap-3 text-center">
        <p className="text-sm font-medium text-foreground">NexaNote couldn't start</p>
        <p className="text-sm text-destructive">{message}</p>
        <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  );
}
