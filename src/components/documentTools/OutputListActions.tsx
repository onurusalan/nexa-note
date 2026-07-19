import { FolderOpen, ExternalLink, RotateCcw } from "lucide-react";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import type { DocumentToolOutput } from "../../lib/documentTools/jobTypes";

/** Same idea as `OutputActions`, for a job that produced several output files at once (e.g. PDF Split). */
export function OutputListActions({
  outputs,
  onOpen,
  onReveal,
  onStartAnother,
}: {
  outputs: DocumentToolOutput[];
  onOpen: (output: DocumentToolOutput) => void;
  onReveal: (output: DocumentToolOutput) => void;
  onStartAnother: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <p className="text-sm text-foreground">
        Created {outputs.length} file{outputs.length === 1 ? "" : "s"}:
      </p>
      <ul aria-label="Output files" className="flex flex-col gap-1.5">
        {outputs.map((output) => (
          <li
            key={output.relativePath}
            className="flex items-center gap-2 rounded border border-border px-2.5 py-1.5 text-sm"
          >
            <span className="min-w-0 flex-1 truncate">{output.fileName}</span>
            <span className="text-xs text-muted-foreground">
              {(output.sizeBytes / 1024).toFixed(0)} KB
            </span>
            <IconButton label={`Open ${output.fileName}`} onClick={() => onOpen(output)}>
              <ExternalLink aria-hidden="true" size={14} />
            </IconButton>
            <IconButton
              label={`Reveal ${output.fileName} in Finder`}
              onClick={() => onReveal(output)}
            >
              <FolderOpen aria-hidden="true" size={14} />
            </IconButton>
          </li>
        ))}
      </ul>
      <div>
        <Button size="sm" variant="ghost" onClick={onStartAnother}>
          <RotateCcw aria-hidden="true" size={14} className="mr-1.5" />
          Start another operation
        </Button>
      </div>
    </div>
  );
}
