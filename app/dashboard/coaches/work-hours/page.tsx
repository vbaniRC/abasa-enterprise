import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachWorkReviewPanel } from "@/app/dashboard/coaches/_components/CoachWorkReviewPanel";
import { getClubSubmittedWorkHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CoachWorkHoursReviewPage() {
  const terminology = await loadClubCoachTerminology();
  const copy = coachWorkHoursMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");

  const workspace = await getClubSubmittedWorkHours();

  return (
    <ModuleShell
      eyebrow={staff.nav}
      title={copy.reviewTitle}
      description={copy.reviewDescription}
      backHref="/dashboard/coaches"
      backLabel={staff.back}
    >
      <ModuleCard title={copy.reviewTitle}>
        <CoachWorkReviewPanel workspace={workspace} />
        <p className="mt-4 text-sm text-content-muted">
          <Link href="/dashboard/coaches" className={ui.link}>
            {staff.back}
          </Link>
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
