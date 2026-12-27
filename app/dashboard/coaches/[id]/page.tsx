import Link from "next/link";

import { ModuleCard, ModuleShell, ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachContactForm } from "@/app/dashboard/coaches/_components/CoachContactForm";
import { CoachIdentityPanel } from "@/app/dashboard/coaches/_components/CoachIdentityPanel";
import { CoachPhotoUpload } from "@/app/dashboard/coaches/_components/CoachPhotoUpload";
import { CoachRowActions } from "@/app/dashboard/coaches/_components/CoachRowActions";
import { getCoachContact } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { getCoachPhotoDisplay } from "@/app/dashboard/coaches/_lib/coach-photo-actions";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

export default async function CoachDetailPage({ params }: PageProps) {
  const result = await getCoachContact(params.id);
  const photo = isFailure(result)
    ? { photoUrl: null, photoSource: "none" as const, canManagePhotos: false }
    : await getCoachPhotoDisplay(params.id);

  return (
    <ModuleShell
      eyebrow="Coaches"
      title={
        isFailure(result)
          ? "Coach"
          : `${result.coach.firstName} ${result.coach.lastName}`
      }
      description="Edit the contact details for this club. Login access is separate."
    >
      <div className="mb-4">
        <Link href="/dashboard/coaches" className={ui.btnSecondary}>
          Back to coaches
        </Link>
      </div>
      {isFailure(result) ? (
        <ModuleCard title="Coach">
          <p className="text-danger">{result.message}</p>
        </ModuleCard>
      ) : (
        <div className="space-y-6">
          <ModuleCard title="Coach profile">
            <CoachPhotoUpload
              coachId={result.coach.id}
              firstName={result.coach.firstName}
              lastName={result.coach.lastName}
              initialPhotoUrl={photo.photoUrl}
              photoSource={photo.photoSource}
              canManagePhotos={photo.canManagePhotos && result.canWrite}
            />
          </ModuleCard>
          <ModuleCard title="Identity">
            <CoachIdentityPanel coachId={result.coach.id} canWrite={result.canWrite} />
          </ModuleCard>
          <ModuleCard title="Edit coach">
            <p className="mb-4 text-sm text-content-muted">
              Programs: {result.coach.programsLabel}. Groups: {result.coach.groupsLabel}.
            </p>
            <CoachContactForm
              mode="edit"
              canWrite={result.canWrite}
              coach={result.coach}
            />
            <div className="mt-6">
              <CoachRowActions
                coachId={result.coach.id}
                coachName={`${result.coach.firstName} ${result.coach.lastName}`.trim()}
                active={result.coach.active}
                canWrite={result.canWrite}
                canDelete={result.canDelete}
                showView={false}
              />
            </div>
          </ModuleCard>
        </div>
      )}
    </ModuleShell>
  );
}
