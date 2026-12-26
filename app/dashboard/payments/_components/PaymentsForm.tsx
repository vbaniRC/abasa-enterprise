"use client";

import { useRef, useState, type ReactNode } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { PaymentsActionResult } from "@/app/dashboard/payments/_lib/actions";

export function PaymentsForm({
  action,
  children,
  submitLabel,
  pendingLabel = "Saving...",
  submitTone = "primary",
  layout = "stack",
  showReset = false,
  confirmMessage,
}: {
  action: (formData: FormData) => Promise<PaymentsActionResult>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  submitTone?: "primary" | "danger";
  layout?: "stack" | "grid";
  showReset?: boolean;
  confirmMessage?: string;
}) {
  const [result, setResult] = useState<PaymentsActionResult | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const confirmedRef = useRef(false);
  const grid = layout === "grid";

  async function submit(formData: FormData) {
    setPending(true);
    const next = await action(formData);
    setResult(next);
    setPending(false);
    setConfirmOpen(false);
  }

  return (
    <form
      ref={formRef}
      className={grid ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}
      action={async (formData) => {
        if (confirmMessage && !confirmedRef.current) {
          setConfirmOpen(true);
          return;
        }
        confirmedRef.current = false;
        await submit(formData);
      }}
    >
      {children}
      <div className={`flex flex-wrap gap-3 ${grid ? "sm:col-span-2" : ""}`}>
        <button
          type="submit"
          className={`${submitTone === "danger" ? ui.btnDanger : ui.btnPrimary} w-full sm:w-auto`}
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        {showReset ? (
          <button
            type="reset"
            className={`${ui.btnSecondary} w-full sm:w-auto`}
            disabled={pending}
            onClick={() => setResult(null)}
          >
            Cancel
          </button>
        ) : null}
      </div>
      {confirmOpen && confirmMessage ? (
        <div
          className={`rounded-2xl border border-panel bg-surface-overlay p-4 shadow-panel ${grid ? "sm:col-span-2" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="payments-confirm-title"
        >
          <p id="payments-confirm-title" className="text-sm font-semibold text-heading">
            Confirm charge generation
          </p>
          <p className="mt-2 text-sm leading-6 text-content">{confirmMessage}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              className={`${ui.btnPrimary} w-full sm:w-auto`}
              disabled={pending}
              onClick={() => {
                confirmedRef.current = true;
                formRef.current?.requestSubmit();
              }}
            >
              {pending ? pendingLabel : "Confirm and generate"}
            </button>
            <button
              type="button"
              className={`${ui.btnSecondary} w-full sm:w-auto`}
              disabled={pending}
              onClick={() => {
                confirmedRef.current = false;
                setConfirmOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {result ? (
        <p
          className={`text-sm leading-6 ${grid ? "sm:col-span-2" : ""} ${
            result.ok ? "text-success" : "text-danger"
          }`}
          role={result.ok ? "status" : "alert"}
        >
          {result.message}
        </p>
      ) : null}
    </form>
  );
}
