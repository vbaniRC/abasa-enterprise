import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachWorkReviewPanel } from "@/app/dashboard/coaches/_components/CoachWorkReviewPanel";
import { getClubSubmittedWorkHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachWorkHoursMessages();

export default async function CoachWorkHoursReviewPage() {
  const workspace = await getClubSubmittedWorkHours();

  return (
    <ModuleShell
      eyebrow="Coaches"
      title={copy.reviewTitle}
      description={copy.reviewDescription}
      backHref="/dashboard/coaches"
      backLabel="Back to coaches"
    >
      <ModuleCard title={copy.reviewTitle}>
        <CoachWorkReviewPanel workspace={workspace} />
        <p className="mt-4 text-sm text-content-muted">
          <Link href="/dashboard/coaches" className={ui.link}>
            Back to coaches
          </Link>
        </p>
      </ModuleCard>
    </ModuleShell>
  );
}
