"use client";

import { useEffect } from "react";

export function PrintMembersButton({ autoPrint = false }: { autoPrint?: boolean }) {
  useEffect(() => {
    if (!autoPrint) return;
    const timer = window.setTimeout(() => window.print(), 250);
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
