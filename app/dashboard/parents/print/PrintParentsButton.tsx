"use client";

import { parentsExportMessages } from "@/app/dashboard/parents/_lib/parents-export-i18n";

export function PrintParentsButton() {
  const messages = parentsExportMessages();

  return (
    <button
      type="button"
      className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-semibold"
      onClick={() => window.print()}
    >
      {messages.printOrSavePdf}
    </button>
  );
}
