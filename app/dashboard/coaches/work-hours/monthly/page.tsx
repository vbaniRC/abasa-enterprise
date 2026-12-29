import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyWorkHoursOverview } from "@/app/dashboard/coaches/_components/CoachMonthlyWorkHoursOverview";
import { getMonthlyWorkHoursOverview } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly-actions";
import { coachWorkHoursMonthlyMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachWorkHoursMonthlyMessages();

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MonthlyWorkHoursPage({ searchParams }: PageProps) {
  const workspace = await getMonthlyWorkHoursOverview({
    year: paramValue(searchParams?.year),
    month: paramValue(searchParams?.month),
    coach: paramValue(searchParams?.coach),
    status: paramValue(searchParams?.status),
    page: paramValue(searchParams?.page),
  });

  return (
    <ModuleShell
      eyebrow="Coaches & Staff"
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches"
      backLabel="Back to coaches"
    >
      <CoachMonthlyWorkHoursOverview workspace={workspace} />
    </ModuleShell>
  );
}
