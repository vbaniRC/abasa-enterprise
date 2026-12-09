"use client";

import { useRouter } from "next/navigation";

import { MemberActionsMenu } from "@/app/dashboard/members/_components/MemberActionsMenu";
import { StatusBadge } from "@/app/dashboard/members/_components/member-ui";
import type { MemberWithPhotoUrl } from "@/app/dashboard/members/_lib/photo-display";
import { MemberAvatar } from "@/components/member/MemberAvatar";

type MemberRowProps = {
  member: MemberWithPhotoUrl;
  createdAtLabel: string;
};

export function MemberRow({ member, createdAtLabel }: MemberRowProps) {
  const router = useRouter();
  const detailsHref = `/dashboard/members/${member.id}`;
  const memberName = `${member.first_name} ${member.last_name}`.trim();

  function openDetails() {
    router.push(detailsHref);
  }

  return (
    <tr
      tabIndex={0}
      role="link"
      aria-label={`Open details for ${memberName}`}
      className="cursor-pointer bg-panel-inset transition hover:bg-panel-soft/80 focus-visible:bg-panel-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
      onClick={openDetails}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          openDetails();
          return;
        }

        if (event.key === " ") {
          event.preventDefault();
          openDetails();
        }
      }}
    >
      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          <MemberAvatar
            firstName={member.first_name}
            lastName={member.last_name}
            photoUrl={member.photoUrl}
            size="sm"
          />
          <span className="font-semibold text-heading">{memberName}</span>
        </div>
      </td>
      <td className="px-5 py-4 text-content-muted">{member.email || "-"}</td>
      <td className="px-5 py-4 text-content-muted">{member.phone || "-"}</td>
      <td className="px-5 py-4">
        <StatusBadge status={member.status} />
      </td>
      <td className="px-5 py-4 text-content-muted">{createdAtLabel}</td>
      <td className="px-5 py-4 text-right">
        <MemberActionsMenu memberId={member.id} memberName={memberName} />
      </td>
    </tr>
  );
}
