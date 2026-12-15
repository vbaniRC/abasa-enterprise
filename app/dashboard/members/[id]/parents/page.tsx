import { notFound } from "next/navigation";

import { MemberParentsPanel } from "@/app/dashboard/members/_components/MemberParentsPanel";
import { listMemberParents } from "@/app/dashboard/members/_lib/member-parents-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  params: { id: string };
};

export default async function MemberParentsPage({ params }: PageProps) {
  const result = await listMemberParents(params.id);

  if (!result.ok) {
    notFound();
  }

  const memberName = `${result.member.firstName} ${result.member.lastName}`;

  return (
    <MemberParentsPanel
      memberId={result.member.id}
      memberName={memberName}
      initialParents={result.parents}
    />
  );
}
