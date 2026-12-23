"use client";

import { useEffect } from "react";

import { planMembersAutoPrint } from "@/app/dashboard/members/_lib/members-print-columns";

let membersAutoPrintPending = false;

export function PrintMembersButton({ autoPrint = false }: { autoPrint?: boolean }) {
  useEffect(() => {
    const plan = planMembersAutoPrint({
      autoPrint,
      href: window.location.href,
      pending: membersAutoPrintPending,
    });
    membersAutoPrintPending = plan.pending;
    if (plan.replacePath) {
      window.history.replaceState(null, "", plan.replacePath);
    }
    if (!plan.schedule) return;
    const timer = window.setTimeout(() => {
      membersAutoPrintPending = false;
      window.print();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [autoPrint]);

  return (
    <button
      type="button"
      className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold"
      onClick={() => window.print()}
    >
      Print or save PDF
    </button>
  );
}
