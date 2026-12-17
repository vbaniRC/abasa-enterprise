import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachContactForm } from "@/app/dashboard/coaches/_components/CoachContactForm";
import { readCoachDirectoryState } from "@/app/dashboard/coaches/_lib/coach-management-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function NewCoachPage() {
  const state = await readCoachDirectoryState();

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Add Coach"
      description="Save a coach contact for this club. This does not create a login."
    >
      <div className="mb-4">
        <Link href="/dashboard/coaches" className={ui.btnSecondary}>
          Back to coaches
        </Link>
      </div>
      <ModuleCard title="Coach contact">
        <CoachContactForm mode="create" canWrite={state.canWrite} />
      </ModuleCard>
    </ModuleShell>
  );
}
