"use client";

import { membersExportMessages } from "@/app/dashboard/members/_lib/members-export-i18n";

export function PrintMembersButton() {
  const messages = membersExportMessages();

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
