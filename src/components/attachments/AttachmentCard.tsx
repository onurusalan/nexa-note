import { type ReactNode } from "react";

/**
 * Shared visual system for the compact "card" presentation of an
 * attachment block (PDF, generic file — audio has its own player and
 * doesn't use this shell, but shares the same spacing/color language).
 * Built after a real, user-reported bug: `pdfBlock.tsx`/
 * `genericFileBlock.tsx` previously rendered with hand-named classes
 * (`nn-pdf-card`, `nn-file-card`, ...) that had **no corresponding CSS
 * anywhere in the codebase** — every title/metadata/action rendered as
 * unstyled inline content, producing exactly the reported symptom
 * ("filename.pdfPDF · 399 KB · 9 pages", "OpenOpen externallyShow in
 * FinderReplaceRemove"). See docs/ATTACHMENT_BLOCK_DESIGN.md.
 *
 * Every piece here uses plain Tailwind utility classes (no new custom
 * class names), matching the pattern `audioBlock.tsx` and
 * `imageBlock.tsx`'s real, styled `.nn-image-*` CSS already use —
 * chosen deliberately so this design system can never again silently
 * reference a class that was never given a CSS rule.
 */
export function AttachmentCardShell({
  children,
  testHookClassName,
}: {
  children: ReactNode;
  /** An additional, purely-a-selector-hook class name for Playwright — never given a CSS rule itself; all real styling here is Tailwind utilities. */
  testHookClassName?: string;
}) {
  return (
    <div
      className={
        "flex w-full gap-3 rounded-lg border border-border bg-muted/20 px-4 py-3" +
        (testHookClassName ? ` ${testHookClassName}` : "")
      }
    >
      {children}
    </div>
  );
}

export function AttachmentIcon({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
      {children}
    </div>
  );
}

/** Title row + metadata row, stacked, each in its own line — never concatenated. */
export function AttachmentInfo({
  title,
  metadata,
  titleTestHookClassName,
  metadataTestHookClassName,
}: {
  title: string;
  metadata: string;
  titleTestHookClassName?: string;
  metadataTestHookClassName?: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
      <span
        className={
          "truncate text-sm font-medium text-foreground" +
          (titleTestHookClassName ? ` ${titleTestHookClassName}` : "")
        }
        title={title}
      >
        {title}
      </span>
      <span
        className={
          "truncate text-xs text-muted-foreground" +
          (metadataTestHookClassName ? ` ${metadataTestHookClassName}` : "")
        }
      >
        {metadata}
      </span>
    </div>
  );
}

/** A single icon-labeled action button — every action is its own element with its own hit target, never bare adjacent text. */
export function AttachmentAction({
  icon,
  label,
  onClick,
  disabled,
  primary,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      className={
        primary
          ? "inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-accent-foreground bg-accent hover:bg-accent/90 disabled:cursor-default disabled:opacity-50"
          : "inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-50"
      }
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

/** The actions row — wraps rather than overflowing at narrow page widths. */
export function AttachmentActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1">{children}</div>;
}

export function AttachmentCaptionInput({
  ariaLabel,
  placeholder,
  defaultValue,
  onCommit,
}: {
  ariaLabel: string;
  placeholder: string;
  defaultValue: string;
  onCommit: (value: string) => void;
}) {
  return (
    <input
      type="text"
      className="mt-1.5 w-full min-w-0 rounded border-none bg-transparent px-0.5 text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/70"
      aria-label={ariaLabel}
      placeholder={placeholder}
      defaultValue={defaultValue}
      onBlur={(event) => {
        if (event.target.value !== defaultValue) onCommit(event.target.value);
      }}
    />
  );
}

export function AttachmentErrorState({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string | null;
  children: ReactNode;
}) {
  return (
    <div
      className="flex items-center gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-3"
      role="alert"
    >
      {icon}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        <strong>{title}</strong>
        {subtitle ? <span className="truncate text-xs text-muted-foreground">{subtitle}</span> : null}
      </div>
      <div className="flex shrink-0 gap-1.5">{children}</div>
    </div>
  );
}

export function AttachmentLoadingState({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div
      className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3.5 text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {icon}
      <span>{label}</span>
    </div>
  );
}

export function AttachmentUploadPlaceholder({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-3.5 text-sm text-muted-foreground hover:bg-muted disabled:cursor-default disabled:opacity-70"
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
