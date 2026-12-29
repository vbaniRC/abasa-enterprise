import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachMonthlyCompensationApprovalDetail } from "@/app/dashboard/coaches/_components/CoachMonthlyCompensationApprovalDetail";
import { getCompensationApprovalDetail } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-actions";
import { coachCompensationApprovalMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-i18n";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const copy = coachCompensationApprovalMessages();

type PageProps = {
  params: { recordId: string };
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MonthlyCompensationApprovalDetailPage({
  params,
  searchParams,
}: PageProps) {
  const workspace = await getCompensationApprovalDetail(params.recordId, {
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
      backHref="/dashboard/coaches/compensation/approval"
      backLabel={copy.back}
    >
      <CoachMonthlyCompensationApprovalDetail workspace={workspace} />
    </ModuleShell>
  );
}
