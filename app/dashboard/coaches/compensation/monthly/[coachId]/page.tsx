import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyCompensationDetail } from "@/app/dashboard/coaches/_components/CoachMonthlyCompensationDetail";
import { getCoachMonthlyCompensationPreview } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-actions";
import {
  compensationPreviewHref,
  parseCompensationPreviewFilters,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import { coachCompensationPreviewMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { coachId: string };
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MonthlyCompensationPreviewDetailPage({
  params,
  searchParams,
}: PageProps) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachCompensationPreviewMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const overviewFilters = {
    year: paramValue(searchParams?.year),
    month: paramValue(searchParams?.month),
    coach: paramValue(searchParams?.coach),
    status: paramValue(searchParams?.status),
    page: paramValue(searchParams?.page),
  };
  const workspace = await getCoachMonthlyCompensationPreview(params.coachId, {
    year: overviewFilters.year,
    month: overviewFilters.month,
    page: paramValue(searchParams?.detailPage),
  });
  const parsedOverviewFilters = parseCompensationPreviewFilters(
    overviewFilters,
    workspace.timeZone
  );

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title={copy.title}
      description={copy.description}
      backHref={compensationPreviewHref(parsedOverviewFilters)}
      backLabel="Back to monthly preview"
    >
      <CoachMonthlyCompensationDetail
        workspace={workspace}
        overviewFilters={parsedOverviewFilters}
      />
    </ModuleShell>
  );
}
