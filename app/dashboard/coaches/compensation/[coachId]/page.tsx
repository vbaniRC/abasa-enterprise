import { ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachCompensationDetail } from "@/app/dashboard/coaches/_components/CoachCompensationDetail";
import { getCoachCompensationDetail } from "@/app/dashboard/coaches/_lib/coach-compensation-actions";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CoachCompensationPage({
  params,
}: {
  params: { coachId: string };
}) {
  const terminology = await loadClubCoachTerminology();
  const copy = coachCompensationMessages("en", terminology);
  const staff = resolveCoachTerminology(terminology, "en");
  const detail = await getCoachCompensationDetail(params.coachId);

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title={copy.configuration}
      description={copy.description}
      backHref="/dashboard/coaches/compensation"
      backLabel="Back to compensation"
    >
      <CoachCompensationDetail
        available={detail.available}
        message={detail.message}
        coachId={"coachId" in detail ? detail.coachId : undefined}
        coachName={"coachName" in detail ? detail.coachName : undefined}
        today={"today" in detail ? detail.today : undefined}
        defaultCurrency={"defaultCurrency" in detail ? detail.defaultCurrency : null}
        agreements={"agreements" in detail ? detail.agreements : undefined}
        audit={"audit" in detail ? detail.audit : undefined}
      />
    </ModuleShell>
  );
}
