"use client";

import { coachesExportMessages } from "@/app/dashboard/coaches/_lib/coaches-export-i18n";

export function PrintCoachesButton() {
  const messages = coachesExportMessages();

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
