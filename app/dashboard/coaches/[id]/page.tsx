import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachContactForm } from "@/app/dashboard/coaches/_components/CoachContactForm";
import { CoachIdentityPanel } from "@/app/dashboard/coaches/_components/CoachIdentityPanel";
import { CoachPhotoUpload } from "@/app/dashboard/coaches/_components/CoachPhotoUpload";
import { CoachProfileHeader } from "@/app/dashboard/coaches/_components/CoachProfileHeader";
import { CoachRowActions } from "@/app/dashboard/coaches/_components/CoachRowActions";
import { CoachTrainingAssignments } from "@/app/dashboard/coaches/_components/CoachTrainingAssignments";
import { CoachWorkHoursPanel } from "@/app/dashboard/coaches/_components/CoachWorkHoursPanel";
import { getCoachContact } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { getCoachProfileWorkHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import { getCoachPhotoDisplay } from "@/app/dashboard/coaches/_lib/coach-photo-actions";
import { getCoachProfileAssignments } from "@/app/dashboard/coaches/_lib/coach-profile-assignment-actions";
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
  const assignments = isFailure(result)
    ? { ok: false as const, message: "Could not load training assignments." }
    : await getCoachProfileAssignments(params.id);
  const workHours = isFailure(result)
    ? null
    : await getCoachProfileWorkHours(params.id);
  const workCopy = coachWorkHoursMessages();

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coach profile"
      description="Member, coach, and login identities stay separate and explicitly linked."
      backHref="/dashboard/coaches"
      backLabel="Back to coaches"
    >
      {isFailure(result) ? (
        <ModuleCard title="Coach">
          <p className="text-danger">{result.message}</p>
        </ModuleCard>
      ) : (
        <div className="min-w-0 space-y-6">
          <CoachProfileHeader
            firstName={result.coach.firstName}
            lastName={result.coach.lastName}
            photoUrl={photo.photoUrl}
            photoSource={photo.photoSource}
            active={result.coach.active}
            linkedMember={result.coach.linkedMember}
            linkedLogin={result.coach.linkedLogin}
          />
          <ModuleCard title="Coach photograph">
            <CoachPhotoUpload
              coachId={result.coach.id}
              firstName={result.coach.firstName}
              lastName={result.coach.lastName}
              initialPhotoUrl={photo.photoUrl}
              photoSource={photo.photoSource}
              canManagePhotos={photo.canManagePhotos && result.canWrite}
              compact
            />
            {photo.canManagePhotos && result.canWrite ? null : (
              <p className="text-sm text-content-muted">
                Photograph changes are not available.
              </p>
            )}
          </ModuleCard>
          <ModuleCard title="Personal Information">
            <CoachContactForm
              mode="edit"
              canWrite={result.canWrite}
              coach={result.coach}
            />
          </ModuleCard>
          <CoachIdentityPanel
            coachId={result.coach.id}
            canWrite={result.canWrite}
          />
          <CoachTrainingAssignments
            coachId={result.coach.id}
            programsLabel={result.coach.programsLabel}
            groupsLabel={result.coach.groupsLabel}
            result={assignments}
          />
          {workHours ? (
            <ModuleCard title={workCopy.workHours}>
              <CoachWorkHoursPanel workspace={workHours} />
            </ModuleCard>
          ) : null}
          <ModuleCard title="Administrative actions">
            <CoachRowActions
              coachId={result.coach.id}
              coachName={`${result.coach.firstName} ${result.coach.lastName}`.trim()}
              active={result.coach.active}
              canWrite={result.canWrite}
              canDelete={result.canDelete}
              showView={false}
            />
          </ModuleCard>
        </div>
      )}
    </ModuleShell>
  );
}
