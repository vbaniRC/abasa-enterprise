import { notFound } from "next/navigation";
import { PencilSquareIcon } from "@heroicons/react/24/outline";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import { updateMember } from "@/app/dashboard/members/actions";
import { MemberGroupAssignments } from "@/app/dashboard/members/_components/MemberGroupAssignments";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { getMemberById } from "@/app/dashboard/members/_lib/actions";
import { getMemberGroupAssignmentData } from "@/app/dashboard/members/_lib/group-assignments";
import { withMemberPhotoUrl } from "@/app/dashboard/members/_lib/photo-display";
import { MemberForm } from "@/components/member/MemberForm";
import { MemberPhotoUpload } from "@/components/member/MemberPhotoUpload";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

export default async function EditMemberPage({ params }: PageProps) {
  const member = await getMemberById(params.id);

  if (!member) {
    notFound();
  }

  // getMemberById already validated the session, manager role, and club scope.
  // Reuse that request-cached access instead of repeating the profile lookup.
  const access = await getDashboardAccess();
  const canManagePhotos = Boolean(
    access.canManageClub && access.clubId && member.club_id === access.clubId
  );

  const [memberWithPhoto, assignmentData] = await Promise.all([
    withMemberPhotoUrl(member),
    getMemberGroupAssignmentData(member.id, { verifiedMember: member }),
  ]);
  const updateMemberAction = updateMember.bind(null, member.id);

  return (
    <MembersShell
      title={`Edit ${member.first_name} ${member.last_name}`}
      description="Update member details inside your authenticated club."
      backHref={`/dashboard/members/${member.id}`}
      action={
        <div className="rounded-2xl border border-panel bg-panel-chip p-4 text-accent-strong">
          <PencilSquareIcon className="h-7 w-7" />
        </div>
      }
    >
      <MembersCard
        title="Member photo"
        description="Upload, replace, or remove the private member photo."
      >
        <MemberPhotoUpload
          memberId={member.id}
          firstName={member.first_name}
          lastName={member.last_name}
          initialPhotoUrl={memberWithPhoto.photoUrl}
          canManagePhotos={canManagePhotos}
        />
      </MembersCard>

      <MembersCard
        title="Member details"
        description="Only allowed member fields are updated, and the member ID is checked against your club."
      >
        <MemberForm
          mode="edit"
          initialData={member}
          onSubmit={updateMemberAction}
        />
      </MembersCard>

      <MembersCard
        title="Programs & Groups"
        description="Assign this member to one or more groups. Program membership is determined by the selected groups."
      >
        {assignmentData ? (
          <MemberGroupAssignments
            memberId={assignmentData.memberId}
            programs={assignmentData.programs}
            initialSelectedGroupIds={assignmentData.selectedGroupIds}
            hasClubPrograms={assignmentData.hasClubPrograms}
            hasClubGroups={assignmentData.hasClubGroups}
          />
        ) : (
          <p className="text-sm text-content-muted">
            Group assignments are unavailable for this member.
          </p>
        )}
      </MembersCard>
    </MembersShell>
  );
}
