"use client";

import { useEffect } from "react";

export function PrintMembersButton({ autoPrint = false }: { autoPrint?: boolean }) {
  useEffect(() => {
    if (!autoPrint) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("print") !== "1") return;
    url.searchParams.delete("print");
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, "", next);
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
