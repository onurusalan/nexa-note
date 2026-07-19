import { FolderOpen, ExternalLink, RotateCcw } from "lucide-react";
import { Button } from "../ui/Button";
import type { DocumentToolOutput } from "../../lib/documentTools/jobTypes";

/** Shown once a job reaches `completed` — real actions on the real output file. */
export function OutputActions({
  output,
  onOpen,
  onReveal,
  onStartAnother,
}: {
  output: DocumentToolOutput;
  onOpen: () => void;
  onReveal: () => void;
  onStartAnother: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <p className="text-sm text-foreground">
        <strong>{output.fileName}</strong>{" "}
        <span className="text-muted-foreground">
          ({(output.sizeBytes / 1024).toFixed(0)} KB)
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onOpen}>
          <ExternalLink aria-hidden="true" size={14} className="mr-1.5" />
          Open
        </Button>
        <Button size="sm" variant="secondary" onClick={onReveal}>
          <FolderOpen aria-hidden="true" size={14} className="mr-1.5" />
          Reveal in Finder
        </Button>
        <Button size="sm" variant="ghost" onClick={onStartAnother}>
          <RotateCcw aria-hidden="true" size={14} className="mr-1.5" />
          Start another operation
        </Button>
      </div>
    </div>
  );
}
