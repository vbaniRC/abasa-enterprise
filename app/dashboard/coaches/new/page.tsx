import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachContactForm } from "@/app/dashboard/coaches/_components/CoachContactForm";
import { readCoachDirectoryState } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { loadStaffPresentation } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function NewCoachPage() {
  const state = await readCoachDirectoryState();
  const staff = await loadStaffPresentation();

  return (
    <ModuleShell
      eyebrow={staff.nav}
      title={staff.add}
      description={`Save a ${staff.singularLower} contact for this club. This does not create a login.`}
    >
      <div className="mb-4">
        <Link href="/dashboard/coaches" className={ui.btnSecondary}>
          {staff.back}
        </Link>
      </div>
      <ModuleCard title={staff.contact}>
        <CoachContactForm mode="create" canWrite={state.canWrite} />
      </ModuleCard>
    </ModuleShell>
  );
}
