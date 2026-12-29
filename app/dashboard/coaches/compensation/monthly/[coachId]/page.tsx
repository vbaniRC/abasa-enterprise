import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyCompensationDetail } from "@/app/dashboard/coaches/_components/CoachMonthlyCompensationDetail";
import { getCoachMonthlyCompensationPreview } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-actions";
import { coachCompensationPreviewMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachCompensationPreviewMessages();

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
  const workspace = await getCoachMonthlyCompensationPreview(params.coachId, {
    year: paramValue(searchParams?.year),
    month: paramValue(searchParams?.month),
    page: paramValue(searchParams?.page),
  });

  return (
    <ModuleShell
      eyebrow="Coaches & Staff"
      title={copy.title}
      description={copy.description}
      backHref="/dashboard/coaches/compensation/monthly"
      backLabel="Back to monthly preview"
    >
      <CoachMonthlyCompensationDetail workspace={workspace} />
    </ModuleShell>
  );
}
