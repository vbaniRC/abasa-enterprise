import Link from "next/link";

import { StatusBadge } from "@/app/dashboard/members/_components/member-ui";
import type { GroupDetailsMember } from "@/app/dashboard/groups/_lib/types";
import { MemberAvatar } from "@/components/member/MemberAvatar";

type GroupMemberRowProps = {
  member: GroupDetailsMember;
};

export function GroupMemberRow({ member }: GroupMemberRowProps) {
  const memberName = `${member.first_name} ${member.last_name}`.trim();
  const detailsHref = `/dashboard/members/${member.id}`;

  return (
    <Link
      href={detailsHref}
      aria-label={`Open details for ${memberName}`}
      className="flex items-center gap-3 rounded-2xl border border-panel bg-panel-inset px-4 py-3 transition hover:border-panel-strong hover:bg-panel-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <MemberAvatar
        firstName={member.first_name}
        lastName={member.last_name}
        photoUrl={member.photoUrl}
        size="sm"
      />
      <span className="min-w-0 flex-1 truncate font-semibold text-heading">
        {memberName}
      </span>
      <StatusBadge status={member.status} />
    </Link>
  );
}
