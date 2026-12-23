import { notFound } from "next/navigation";

import { ModuleAlert } from "@/app/dashboard/_components/ModuleShell";
import { MembersShell } from "@/app/dashboard/members/_components/member-ui";
import { MemberParentsPanel } from "@/app/dashboard/members/_components/MemberParentsPanel";
import { listMemberParents } from "@/app/dashboard/members/_lib/member-parents-actions";
import { getParentManagementStatus } from "@/app/dashboard/parents/_lib/parent-management-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

function isMissingMemberResult(message: string) {
  return message === "Member not found." || message === "Invalid member ID.";
}

export default async function MemberParentsPage({ params }: PageProps) {
  const [result, status] = await Promise.all([
    listMemberParents(params.id),
    getParentManagementStatus(),
  ]);

  if (result.ok === false) {
    const { message } = result;

    if (isMissingMemberResult(message)) {
      notFound();
    }

    return (
      <MembersShell
        title="Parents"
        description="Linked parent contacts for this member."
        backHref="/dashboard/members"
      >
        <ModuleAlert tone="danger">{message}</ModuleAlert>
      </MembersShell>
    );
  }

  const memberName = `${result.member.firstName} ${result.member.lastName}`;

  return (
    <MembersShell
      title="Parents"
      description={`Parent contacts for ${memberName}.`}
      backHref={`/dashboard/members/${result.member.id}`}
    >
      <MemberParentsPanel
        key={result.parents
          .map((parent) =>
            [
              parent.parentId,
              parent.firstName,
              parent.lastName,
              parent.email,
              parent.phone,
              parent.relation,
            ].join(":")
          )
          .join("|")}
        memberId={result.member.id}
        memberName={memberName}
        initialParents={result.parents}
        canWrite={status.canWrite}
        canSearch={status.canSearch}
        canCreate={status.canCreate}
      />
    </MembersShell>
  );
}
