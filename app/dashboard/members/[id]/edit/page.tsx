import { notFound } from "next/navigation";
import { PencilSquareIcon } from "@heroicons/react/24/outline";

import { updateMember } from "@/app/dashboard/members/actions";
import {
  MembersCard,
  MembersShell,
} from "@/app/dashboard/members/_components/member-ui";
import { getMemberById } from "@/app/dashboard/members/_lib/actions";
import { getMemberPhotoViewerAccess } from "@/app/dashboard/members/_lib/photo-actions";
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

  const [memberWithPhoto, access] = await Promise.all([
    withMemberPhotoUrl(member),
    getMemberPhotoViewerAccess(),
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
          canManagePhotos={access.canManagePhotos}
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
    </MembersShell>
  );
}
