import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachWorkHoursPanel } from "@/app/dashboard/coaches/_components/CoachWorkHoursPanel";
import { getOwnCoachWorkHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachWorkHoursMessages();

export default async function MyWorkHoursPage() {
  const workspace = await getOwnCoachWorkHours();

  return (
    <ModuleShell
      eyebrow="Coach"
      title={copy.myWorkHours}
      description={copy.myWorkHoursDescription}
    >
      <ModuleCard title={copy.workHours}>
        <CoachWorkHoursPanel workspace={workspace} />
      </ModuleCard>
    </ModuleShell>
  );
}
