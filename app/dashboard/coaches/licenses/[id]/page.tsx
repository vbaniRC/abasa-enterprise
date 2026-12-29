import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachLicenseDetail } from "@/app/dashboard/coaches/_components/CoachLicenseDetail";
import { getCoachLicenseDetail } from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { loadStaffPresentation } from "@/app/dashboard/coaches/_lib/coach-terminology-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CoachLicenseDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const staff = await loadStaffPresentation();
  const detail = await getCoachLicenseDetail(params.id);

  return (
    <ModuleShell
      eyebrow={staff.eyebrow}
      title="License"
      description="License details, documents, and history."
      backHref="/dashboard/coaches/licenses"
      backLabel="Back to licenses"
    >
      {detail.ok ? (
        <CoachLicenseDetail
          license={detail.license}
          documents={detail.documents}
          audit={detail.audit}
        />
      ) : (
        <ModuleCard title="License">
          <p className="text-danger">{detail.message}</p>
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
