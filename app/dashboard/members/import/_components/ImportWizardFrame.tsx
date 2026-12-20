"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";

import { ui } from "@/app/dashboard/_components/ModuleShell";

export const IMPORT_WIZARD_STEPS = [
  { id: "upload", label: "Upload", subtitle: "Choose the Excel or CSV roster from your computer." },
  { id: "mapping", label: "Columns", subtitle: "Match each column to a member detail." },
  { id: "preview", label: "Preview", subtitle: "Review the rows before continuing." },
  { id: "review", label: "Duplicates", subtitle: "Resolve people who may already be members." },
  { id: "confirm", label: "Confirm", subtitle: "Check the summary, then run the dry-run." },
  { id: "result", label: "Result", subtitle: "Dry-run result. Nothing was saved." },
] as const;

export type ImportWizardStepId = (typeof IMPORT_WIZARD_STEPS)[number]["id"];

const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function quietButton(disabled: boolean) {
  return clsx(
    "inline-flex w-full items-center justify-center rounded-full border px-3 py-3 text-sm font-semibold",
    disabled
      ? "cursor-not-allowed border-panel bg-panel-inset text-content-faint"
      : "border-panel text-content-muted hover:border-panel-strong hover:text-heading"
  );
}

export function ImportWizardFrame({
  step,
  busy = false,
  canNext,
  nextLabel,
  confirmClose = false,
  onBack,
  onCancel,
  onNext,
  onStay,
  onConfirmClose,
  subtitle,
  children,
}: {
  step: ImportWizardStepId;
  busy?: boolean;
  canNext: boolean;
  nextLabel: string;
  confirmClose?: boolean;
  onBack: () => void;
  onCancel: () => void;
  onNext: () => void;
  onStay: () => void;
  onConfirmClose: () => void;
  subtitle?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const index = IMPORT_WIZARD_STEPS.findIndex((item) => item.id === step);
  const current = IMPORT_WIZARD_STEPS[index] ?? IMPORT_WIZARD_STEPS[0];
  const stepNumber = index + 1;
  const percent = Math.round((stepNumber / IMPORT_WIZARD_STEPS.length) * 100);
  const backDisabled = busy || step === "upload";
  const nextDisabled = busy || !canNext;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const blocked: Element[] = [];
    for (const child of Array.from(document.body.children)) {
      if (child.contains(dialogRef.current)) continue;
      if (child.hasAttribute("inert")) continue;
      child.setAttribute("inert", "");
      blocked.push(child);
    }
    return () => {
      document.body.style.overflow = previous;
      for (const child of blocked) child.removeAttribute("inert");
    };
  }, [mounted]);

  useEffect(() => {
    if (confirmClose) {
      dialogRef.current?.querySelector<HTMLElement>("[data-confirm-stay]")?.focus();
      return;
    }
    headingRef.current?.focus();
  }, [step, confirmClose]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (busy) return;
        if (confirmClose) onStay();
        else onCancel();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const dialog = (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close import wizard"
        className="absolute inset-0 bg-[rgb(2_6_23/0.72)] backdrop-blur-md"
        tabIndex={-1}
        onClick={() => {
          if (!busy) onCancel();
        }}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        className="relative flex h-[100dvh] w-full min-h-0 flex-col overflow-hidden rounded-t-3xl border border-panel bg-background text-content shadow-xl sm:h-[min(92dvh,52rem)] sm:max-w-5xl sm:rounded-3xl"
      >
        <header className="flex shrink-0 items-start gap-4 border-b border-panel px-5 py-5 sm:px-8">
          <div
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-base font-bold text-accent-strong"
          >
            A
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-content-faint">
              Step {stepNumber} of {IMPORT_WIZARD_STEPS.length}
            </p>
            <h2
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className="mt-1 text-2xl font-semibold tracking-tight text-heading outline-none sm:text-3xl"
            >
              Import Members
            </h2>
            <p id={subtitleId} className="mt-1 text-sm leading-6 text-content-muted">
              {subtitle ?? current.subtitle}
            </p>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
          {children}
        </div>
        <footer className="shrink-0 border-t border-panel px-5 py-4 sm:px-8">
          <div className="flex items-center justify-between gap-3 text-xs font-medium text-content-subtle">
            <span>Wizard progress</span>
            <span>
              Step {stepNumber} of {IMPORT_WIZARD_STEPS.length}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-chip"
            role="progressbar"
            aria-label="Wizard progress"
            aria-valuemin={1}
            aria-valuemax={IMPORT_WIZARD_STEPS.length}
            aria-valuenow={stepNumber}
            aria-valuetext={`Step ${stepNumber} of ${IMPORT_WIZARD_STEPS.length}, ${current.label}`}
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          <ol className="mt-3 hidden gap-2 sm:flex">
            {IMPORT_WIZARD_STEPS.map((item, itemIndex) => (
              <li
                key={item.id}
                aria-current={item.id === step ? "step" : undefined}
                className={clsx(
                  "flex-1 text-center text-[0.68rem] font-semibold uppercase tracking-[0.12em]",
                  item.id === step && "text-heading",
                  itemIndex < index && "text-accent-strong",
                  itemIndex > index && "text-content-faint"
                )}
              >
                {item.label}
              </li>
            ))}
          </ol>
          <div className="mt-3 sm:hidden">
            <p className="text-center text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-heading">
              {current.label}
            </p>
            <div className="mt-2 flex items-center justify-center gap-2" aria-hidden="true">
              {IMPORT_WIZARD_STEPS.map((item, itemIndex) => (
                <span
                  key={item.id}
                  className={clsx(
                    "h-2 w-2 rounded-full",
                    item.id === step && "bg-accent-strong",
                    itemIndex < index && "bg-accent/70",
                    itemIndex > index && "bg-white/20"
                  )}
                />
              ))}
            </div>
          </div>
          {confirmClose ? (
            <div className="mt-4 rounded-2xl border border-warning/30 bg-warning/10 p-4" role="alertdialog" aria-label="Close the wizard">
              <p className="text-sm font-semibold text-heading">Close the wizard?</p>
              <p className="mt-1 text-sm leading-6 text-content-muted">
                Your entries in this session will be cleared. Nothing has been saved.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button type="button" data-confirm-stay className={ui.btnSecondary} onClick={onStay}>
                  Keep working
                </button>
                <button
                  type="button"
                  className={ui.btnDanger}
                  disabled={busy}
                  onClick={busy ? undefined : onConfirmClose}
                >
                  Close wizard
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <button type="button" className={quietButton(backDisabled)} disabled={backDisabled} onClick={onBack}>
                Back
              </button>
              <button type="button" className={quietButton(busy)} disabled={busy} onClick={onCancel}>
                Cancel
              </button>
              <button
                type="button"
                className={nextDisabled ? quietButton(true) : clsx(ui.btnPrimary, "w-full px-3")}
                disabled={nextDisabled}
                onClick={onNext}
              >
                {busy ? "Working…" : nextLabel}
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );

  if (!mounted || typeof document === "undefined") return null;
  return createPortal(dialog, document.body);
}
