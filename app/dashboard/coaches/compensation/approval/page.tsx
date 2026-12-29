import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyCompensationApproval } from "@/app/dashboard/coaches/_components/CoachMonthlyCompensationApproval";
import { getMonthlyCompensationApproval } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-actions";
import { coachCompensationApprovalMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-i18n";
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

export default async function MonthlyCompensationApprovalPage({
  searchParams,
}: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachCompensationApprovalMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const workspace = await getMonthlyCompensationApproval({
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
      <CoachMonthlyCompensationApproval workspace={workspace} />
    </ModuleShell>
  );
}
