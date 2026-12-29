import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachCompensationOverview } from "@/app/dashboard/coaches/_components/CoachCompensationOverview";
import { getCompensationOverview } from "@/app/dashboard/coaches/_lib/coach-compensation-actions";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";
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

export default async function CompensationOverviewPage({ searchParams }: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachCompensationMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const workspace = await getCompensationOverview(paramValue(searchParams?.page));

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches"
      backLabel={staff.back}
    >
      <CoachCompensationOverview
        available={workspace.available}
        message={workspace.message}
        rows={workspace.rows}
        page={workspace.page}
        pageCount={workspace.pageCount}
      />
    </ModuleShell>
  );
}
