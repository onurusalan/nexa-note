import { ConfirmationDialog } from "../ui/ConfirmationDialog";

export interface MoveToTrashDialogProps {
  open: boolean;
  pageTitle: string;
  hasChildren: boolean;
  isTrashing: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation copy is deliberately careful not to describe Trash as permanent deletion. */
export function MoveToTrashDialog({
  open,
  pageTitle,
  hasChildren,
  isTrashing,
  onConfirm,
  onCancel,
}: MoveToTrashDialogProps) {
  const description = hasChildren
    ? `"${pageTitle}" and its nested pages will move to Trash and won't appear in your workspace. This is not permanent deletion — you can restore it later from Trash.`
    : `"${pageTitle}" will move to Trash and won't appear in your workspace. This is not permanent deletion — you can restore it later from Trash.`;

  return (
    <ConfirmationDialog
      open={open}
      title="Move to Trash?"
      description={description}
      confirmLabel="Move to Trash"
      destructive
      isConfirming={isTrashing}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
