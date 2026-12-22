import { ArrowLeft, ArrowRight, CircleHelp, Sparkles } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Guided wizard building blocks shared by every step-by-step flow in
 * PlanitService (Property Record setup wizard, and next the Quote / Contract
 * acceptance guide) so they share one look and one interaction model:
 * one clear screen per step, a progress bar, Back / Next, "Skip for now" on
 * optional steps, and an inline "Help me fill this in" panel on every step.
 */

export type WizardStep = {
  id: string;
  /** Short label under the progress bar, e.g. "Address". */
  label: string;
};

/** "Step 2 of 4" plus a progress bar and clickable step labels (visited steps only). */
export function WizardProgress({
  steps,
  current,
  onJump,
  className,
}: {
  steps: WizardStep[];
  /** Zero-based index of the current step. */
  current: number;
  /** Called when the user clicks an earlier step label. */
  onJump?: (index: number) => void;
  className?: string;
}) {
  const total = steps.length;
  const safe = Math.min(Math.max(current, 0), Math.max(total - 1, 0));
  const pct = total > 0 ? Math.round(((safe + 1) / total) * 100) : 0;
  return (
    <div className={cn("space-y-2", className)} data-wizard-progress>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <p className="font-medium">
          Step {safe + 1} of {total}
        </p>
        <p className="text-muted-foreground">{steps[safe]?.label}</p>
      </div>
      <div
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={safe + 1}
        aria-valuetext={`Step ${safe + 1} of ${total}: ${steps[safe]?.label ?? ""}`}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ol className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {steps.map((step, i) => {
          const done = i < safe;
          const active = i === safe;
          const clickable = Boolean(onJump) && i < safe;
          return (
            <li key={step.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onJump?.(i)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "inline-flex items-center gap-1 disabled:cursor-default",
                  active
                    ? "font-medium text-foreground"
                    : done
                      ? "text-primary underline-offset-2 hover:underline"
                      : "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-4 items-center justify-center rounded-full text-[10px]",
                    active || done
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {i + 1}
                </span>
                {step.label}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** One step = one card: warm greeting line, clear title, short intro, fields, helper. */
export function WizardStepCard({
  eyebrow,
  title,
  intro,
  children,
  footer,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "space-y-4 rounded-xl bg-card p-4 shadow-[var(--shadow-border)] sm:p-5",
        className,
      )}
      data-wizard-step
    >
      <header className="space-y-1">
        {eyebrow ? (
          <p className="inline-flex items-center gap-1 text-xs font-medium tracking-wide text-secondary uppercase">
            <Sparkles className="size-3" aria-hidden />
            {eyebrow}
          </p>
        ) : null}
        <h2 className="font-display text-2xl font-medium tracking-tight">{title}</h2>
        {intro ? <p className="text-sm text-muted-foreground">{intro}</p> : null}
      </header>
      <div className="space-y-3">{children}</div>
      {footer ? <div className="pt-1">{footer}</div> : null}
    </section>
  );
}

/** Collapsible "Help me fill this in" panel. Closed by default so the step stays calm. */
export function HelpMeFillThisIn({
  children,
  label = "Help me fill this in",
  defaultOpen = false,
  className,
}: {
  children: ReactNode;
  label?: string;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className={cn("space-y-2", className)} data-wizard-help>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-secondary underline-offset-2 hover:underline"
      >
        <CircleHelp className="size-4" aria-hidden />
        {label}
      </button>
      {open ? (
        <div
          id={panelId}
          className="space-y-2 rounded-lg bg-secondary/5 px-3 py-3 text-sm shadow-[var(--shadow-border)]"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** Secondary "Skip for now" action for optional steps. */
export function SkipForNow({
  onClick,
  children = "Skip for now",
  disabled,
  className,
}: {
  onClick: () => void;
  children?: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-wizard-skip
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-60",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Back on the left; Skip for now + Next (or the final action) on the right. */
export function WizardNav({
  onBack,
  onNext,
  onSkip,
  skipLabel,
  nextLabel = "Next",
  nextDisabled,
  busy,
  nextType = "button",
  className,
}: {
  onBack?: () => void;
  onNext?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  nextLabel?: ReactNode;
  nextDisabled?: boolean;
  busy?: boolean;
  /** "submit" lets Enter in a field advance the step through the form. */
  nextType?: "button" | "submit";
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap items-center justify-between gap-2", className)}
      data-wizard-nav
    >
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          className="inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground disabled:opacity-60"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back
        </button>
      ) : (
        <span />
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {onSkip ? (
          <SkipForNow onClick={onSkip} disabled={busy}>
            {skipLabel}
          </SkipForNow>
        ) : null}
        <button
          type={nextType}
          onClick={nextType === "button" ? onNext : undefined}
          disabled={nextDisabled || busy}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:pointer-events-none disabled:opacity-50"
        >
          {nextLabel}
          {nextType === "button" || nextLabel === "Next" ? (
            <ArrowRight className="size-4" aria-hidden />
          ) : null}
        </button>
      </div>
    </div>
  );
}
