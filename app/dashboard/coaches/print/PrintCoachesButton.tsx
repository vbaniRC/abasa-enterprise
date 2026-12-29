"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { coachesExportMessages } from "@/app/dashboard/coaches/_lib/coaches-export-i18n";

export function PrintCoachesButton() {
  const staff = useCoachTerminology();
  const messages = coachesExportMessages("en", staff.key);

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
