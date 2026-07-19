/**
 * Shared job state machine for every Document Tools operation — see
 * docs/DOCUMENT_TOOLS_ARCHITECTURE.md "Conversion Job Architecture".
 * Every tool (merge, split, organize, ...) reuses this same shape rather
 * than inventing its own ad hoc loading/error booleans.
 */
export type JobStage =
  | "idle"
  | "selecting"
  | "validating"
  | "preparing"
  | "processing"
  | "finalizing"
  | "completed"
  | "cancelled"
  | "failed";

/** What a Rust command actually returns for a written output file — never an absolute path, only a path relative to `document_tools_output` inside the app's own sandboxed data directory. */
export interface DocumentToolOutput {
  relativePath: string;
  fileName: string;
  sizeBytes: number;
}

export type JobState =
  | { stage: "idle" }
  | { stage: "selecting" }
  | { stage: "validating" }
  | { stage: "preparing" }
  | { stage: "processing" }
  | { stage: "finalizing" }
  | { stage: "completed"; output: DocumentToolOutput }
  | { stage: "cancelled" }
  | { stage: "failed"; message: string };

/** Same shape as {@link JobState}, for a tool whose single operation produces several output files at once (e.g. PDF Split). */
export type MultiOutputJobState =
  | { stage: "idle" }
  | { stage: "selecting" }
  | { stage: "validating" }
  | { stage: "preparing" }
  | { stage: "processing" }
  | { stage: "finalizing" }
  | { stage: "completed"; outputs: DocumentToolOutput[] }
  | { stage: "cancelled" }
  | { stage: "failed"; message: string };
