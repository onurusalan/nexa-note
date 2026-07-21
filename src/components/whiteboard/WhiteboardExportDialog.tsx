import { useMemo, useState } from "react";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { SidePanel } from "../ui/SidePanel";
import { Button } from "../ui/Button";
import {
  EXPORT_SCALES,
  estimateExportDimensions,
  resolveExportSelection,
  validateExportDimensions,
  type ExportBackground,
  type ExportFormat,
  type ExportOptions,
  type ExportPadding,
  type ExportScale,
  type ExportScope,
} from "../../lib/whiteboard/whiteboardExportGeometry";
import type { ExportResult } from "../../lib/whiteboard/whiteboardExport";

export interface WhiteboardExportDialogProps {
  open: boolean;
  elements: readonly NonDeletedExcalidrawElement[];
  selectedElementIds: Readonly<Record<string, boolean>>;
  onClose: () => void;
  onExport: (options: ExportOptions) => Promise<ExportResult>;
}

const PADDING_OPTIONS: { value: ExportPadding; label: string }[] = [
  { value: "none", label: "None" },
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

const BACKGROUND_OPTIONS: { value: ExportBackground; label: string }[] = [
  { value: "white", label: "White" },
  { value: "current", label: "Current canvas" },
  { value: "transparent", label: "Transparent" },
];

/**
 * Phase 11 — the professional export dialog. A real NexaNote panel
 * (not Excalidraw's own built-in export UI, which this app disables
 * via `UIOptions.canvasActions.export: false` — see `WhiteboardCanvas.tsx`),
 * offering export scope, format, background, scale, and padding, with
 * a live dimension estimate and safety warning computed from
 * Excalidraw's own `getCommonBounds` (via `estimateExportDimensions`)
 * — never a second bounds engine. See docs/WHITEBOARD_EXPORT.md.
 *
 * `elements`/`selectedElementIds` are a single snapshot passed down by
 * the caller at the moment the dialog opens — this component never
 * re-reads the live Excalidraw API itself, so changing an option here
 * can't race a concurrent edit, and there is only ever one scene
 * snapshot per dialog session (see docs/WHITEBOARD_EXPORT.md
 * "Performance").
 */
export function WhiteboardExportDialog({
  open,
  elements,
  selectedElementIds,
  onClose,
  onExport,
}: WhiteboardExportDialogProps) {
  const [scope, setScope] = useState<ExportScope>("entire-board");
  const [format, setFormat] = useState<ExportFormat>("png");
  const [background, setBackground] = useState<ExportBackground>("white");
  const [scale, setScale] = useState<ExportScale>(1);
  const [padding, setPadding] = useState<ExportPadding>("medium");
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSelection = useMemo(
    () => Object.values(selectedElementIds).some(Boolean),
    [selectedElementIds],
  );

  const exportElements = useMemo(() => {
    if (scope === "entire-board") return elements;
    return resolveExportSelection(elements, selectedElementIds) as readonly NonDeletedExcalidrawElement[];
  }, [elements, scope, selectedElementIds]);

  const estimate = useMemo(
    () => estimateExportDimensions(exportElements, padding, scale),
    [exportElements, padding, scale],
  );
  const dimensionCheck = useMemo(() => validateExportDimensions(estimate), [estimate]);

  const isEmpty = exportElements.length === 0;
  const canExport = !isEmpty && dimensionCheck.safety !== "block" && !isExporting;

  async function handleExport() {
    if (!canExport) return;
    setIsExporting(true);
    setError(null);
    try {
      const result = await onExport({ scope, format, background, scale, padding });
      if (result.status === "success") {
        onClose();
      } else if (result.status !== "empty") {
        setError(result.message ?? "Export failed.");
      }
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <SidePanel open={open} titleId="whiteboard-export-title" title="Export" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Export</legend>
          <div role="radiogroup" aria-label="Export scope" className="flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted">
              <input
                type="radio"
                name="export-scope"
                checked={scope === "entire-board"}
                onChange={() => setScope("entire-board")}
              />
              Entire whiteboard
            </label>
            <label
              className={`flex items-center gap-2 rounded-md border border-border p-2 text-sm ${
                hasSelection ? "cursor-pointer hover:bg-muted" : "cursor-not-allowed opacity-50"
              }`}
            >
              <input
                type="radio"
                name="export-scope"
                checked={scope === "selection"}
                disabled={!hasSelection}
                onChange={() => setScope("selection")}
              />
              Current selection
            </label>
          </div>
          {!hasSelection && (
            <p className="text-xs text-muted-foreground">Select one or more elements on the canvas to export just a selection.</p>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Format</legend>
          <div role="radiogroup" aria-label="Export format" className="flex gap-2">
            {(["png", "svg"] as const).map((value) => (
              <label
                key={value}
                className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted"
              >
                <input type="radio" name="export-format" checked={format === value} onChange={() => setFormat(value)} />
                {value.toUpperCase()}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">Background</legend>
          <div role="radiogroup" aria-label="Export background" className="flex flex-col gap-1.5">
            {BACKGROUND_OPTIONS.map((option) => (
              <label key={option.value} className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-2 text-sm hover:bg-muted">
                <input
                  type="radio"
                  name="export-background"
                  checked={background === option.value}
                  onChange={() => setBackground(option.value)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label htmlFor="export-scale" className="text-xs font-medium text-muted-foreground">
            Scale
          </label>
          <select
            id="export-scale"
            value={scale}
            onChange={(event) => setScale(Number(event.target.value) as ExportScale)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          >
            {EXPORT_SCALES.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="export-padding" className="text-xs font-medium text-muted-foreground">
            Padding
          </label>
          <select
            id="export-padding"
            value={padding}
            onChange={(event) => setPadding(event.target.value as ExportPadding)}
            className="h-8 rounded-md border border-border bg-background px-2 text-sm"
          >
            {PADDING_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div role="status" className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
          {isEmpty ? (
            <span>{scope === "selection" ? "Nothing exportable is selected." : "This board has nothing to export yet."}</span>
          ) : (
            <span>
              Estimated size: {estimate.width}×{estimate.height}px
              {format === "png" ? ` (${estimate.megapixels}MP)` : ""}
            </span>
          )}
        </div>

        {dimensionCheck.message && (
          <p role="alert" className={`text-xs ${dimensionCheck.safety === "block" ? "text-destructive" : "text-amber-600"}`}>
            {dimensionCheck.message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isExporting}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={!canExport} onClick={() => void handleExport()}>
            {isExporting ? "Exporting…" : "Export"}
          </Button>
        </div>
      </div>
    </SidePanel>
  );
}
