"use client";

import { useState, type ReactNode } from "react";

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
}: {
  action: (formData: FormData) => Promise<PaymentsActionResult>;
  children: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  submitTone?: "primary" | "danger";
  layout?: "stack" | "grid";
  showReset?: boolean;
}) {
  const [result, setResult] = useState<PaymentsActionResult | null>(null);
  const [pending, setPending] = useState(false);
  const grid = layout === "grid";

  return (
    <form
      className={grid ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}
      action={async (formData) => {
        setPending(true);
        const next = await action(formData);
        setResult(next);
        setPending(false);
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
