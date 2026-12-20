"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpTrayIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

import {
  ModuleAlert,
  ModuleChip,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { SAMPLE_DIRECTORY } from "@/app/dashboard/members/import-prototype/_lib/demo-data";
import { ImportWizardPrototype } from "@/app/dashboard/members/import-prototype/_components/ImportWizardPrototype";

export function ImportPrototypePage() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const launchRef = useRef<HTMLButtonElement>(null);
  const backgroundRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const background = backgroundRef.current;

    if (!background) {
      return;
    }

    if (open) {
      background.setAttribute("inert", "");
    } else {
      background.removeAttribute("inert");
    }
  }, [open]);

  function closeWizard(reason: "cancel" | "finish") {
    setOpen(false);
    setNotice(
      reason === "finish"
        ? "Practice finished. The sample directory is unchanged."
        : null
    );
    window.setTimeout(() => launchRef.current?.focus(), 0);
  }

  return (
    <MembersShell
      title="Members"
      description="Practise the Excel import without changing the club directory. The people below are samples."
      action={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <ModuleChip>
            <p className="font-semibold text-heading">Practice</p>
            <p className="mt-1">Nothing is saved</p>
          </ModuleChip>
          <button
            ref={launchRef}
            type="button"
            className={clsx(ui.btnPrimary, "w-full sm:w-auto")}
            onClick={() => {
              setNotice(null);
              setOpen(true);
            }}
          >
            <ArrowUpTrayIcon className="h-5 w-5" />
            Import Excel
          </button>
        </div>
      }
    >
      <div ref={backgroundRef} aria-hidden={open ? true : undefined}>
        {notice ? <ModuleAlert tone="success">{notice}</ModuleAlert> : null}
        <MembersCard
          title="Sample directory"
          description="Shown so the club screen stays visible behind the wizard. These records are not loaded from the club."
        >
          <ul className="space-y-3 sm:hidden">
            {SAMPLE_DIRECTORY.map((member) => (
              <li
                key={member.email}
                className="rounded-2xl border border-panel bg-panel-inset px-4 py-3"
              >
                <p className="text-sm font-semibold text-heading">{member.name}</p>
                <p className="mt-1 text-sm text-content">{member.email}</p>
                <p className="mt-1 text-sm text-content-muted">
                  {member.phone} · {member.status}
                </p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-3xl border border-panel sm:block">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
                <tr>
                  <th className="px-5 py-4 font-semibold">Name</th>
                  <th className="px-5 py-4 font-semibold">Email</th>
                  <th className="px-5 py-4 font-semibold">Phone</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-panel">
                {SAMPLE_DIRECTORY.map((member) => (
                  <tr key={member.email}>
                    <td className="px-5 py-4 text-sm font-medium text-heading">
                      {member.name}
                    </td>
                    <td className="px-5 py-4 text-sm text-content">{member.email}</td>
                    <td className="px-5 py-4 text-sm text-content">{member.phone}</td>
                    <td className="px-5 py-4 text-sm text-content">{member.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MembersCard>
      </div>
      {open ? <ImportWizardPrototype onClose={closeWizard} /> : null}
    </MembersShell>
  );
}
