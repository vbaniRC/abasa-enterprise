import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyCompensationPreview } from "@/app/dashboard/coaches/_components/CoachMonthlyCompensationPreview";
import { getMonthlyCompensationPreview } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-actions";
import { coachCompensationPreviewMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MonthlyCompensationPreviewPage({
  searchParams,
}: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachCompensationPreviewMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const workspace = await getMonthlyCompensationPreview({
    year: paramValue(searchParams?.year),
    month: paramValue(searchParams?.month),
    coach: paramValue(searchParams?.coach),
    status: paramValue(searchParams?.status),
    page: paramValue(searchParams?.page),
  });

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches/compensation"
      backLabel="Back to compensation"
    >
      <CoachMonthlyCompensationPreview workspace={workspace} />
    </ModuleShell>
  );
}
