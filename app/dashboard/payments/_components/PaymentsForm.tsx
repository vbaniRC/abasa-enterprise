"use client";

import { useState, type ReactNode } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { PaymentsActionResult } from "@/app/dashboard/payments/_lib/actions";

export function PaymentsForm({
  action,
  children,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<PaymentsActionResult>;
  children: ReactNode;
  submitLabel: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-4"
      action={async (formData) => {
        setPending(true);
        const result = await action(formData);
        setMessage(result.message);
        setPending(false);
      }}
    >
      {children}
      <button type="submit" className={ui.btnPrimary} disabled={pending}>
        {pending ? "Saving..." : submitLabel}
      </button>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </form>
  );
}
