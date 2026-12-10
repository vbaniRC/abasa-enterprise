import Link from "next/link";

import { ModuleAlert } from "@/app/dashboard/_components/ModuleShell";
import { PrepareRosterButton } from "@/app/dashboard/training-sessions/_components/PrepareRosterButton";
import { formatRosterCountLabel } from "@/app/dashboard/training-sessions/_lib/roster";
import type {
  TrainingSessionRosterMember,
  TrainingSessionRosterState,
  TrainingSessionStatus,
} from "@/app/dashboard/training-sessions/_lib/types";
import { MemberAvatar } from "@/components/member/MemberAvatar";

type SessionRosterPanelProps = {
  sessionId: string;
  status: TrainingSessionStatus;
  roster: TrainingSessionRosterState;
  canManage: boolean;
};

function formatPreparedAt(value: string) {
  return new Date(value).toLocaleString("hr-HR", {
    timeZone: "Europe/Zagreb",
  });
}

function RosterMemberList({
  members,
}: {
  members: TrainingSessionRosterMember[];
}) {
  if (members.length === 0) {
    return (
      <p className="text-sm text-content-muted">
        No athletes were eligible when this roster was prepared.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-panel">
      {members.map((member) => {
        const name = `${member.first_name} ${member.last_name}`.trim();

        return (
          <li key={member.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <MemberAvatar
              firstName={member.first_name}
              lastName={member.last_name}
              photoUrl={member.photoUrl}
              size="sm"
            />
            <Link
              href={`/dashboard/members/${member.id}`}
              className="text-sm font-medium text-heading hover:underline"
            >
              {name || "Member"}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function SessionRosterPanel({
  sessionId,
  status,
  roster,
  canManage,
}: SessionRosterPanelProps) {
  if (!roster.prepared) {
    if (status === "cancelled") {
      return (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">
            Roster cannot be prepared for a cancelled training session.
          </p>
          <p className="text-sm text-content-muted">
            Reactivate the session first if a frozen roster is still required.
          </p>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-heading">Roster not prepared</p>
          <p className="text-sm text-content-muted">
            Prepare the roster from the Group’s current active members. Once
            prepared, the roster is frozen and will not change with later Group
            membership updates.
          </p>
        </div>
        {canManage ? (
          <PrepareRosterButton sessionId={sessionId} />
        ) : (
          <p className="text-sm text-content-muted">
            Only club managers can prepare the roster.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-heading">Roster prepared</p>
        {roster.prepared_at ? (
          <p className="text-sm text-content-muted">
            Prepared {formatPreparedAt(roster.prepared_at)}
          </p>
        ) : null}
        <p className="text-sm text-heading">
          {formatRosterCountLabel(roster.count)}
        </p>
      </div>

      <ModuleAlert>
        This list is historical eligibility for this training session. Attendance
        status is not recorded here.
      </ModuleAlert>

      <RosterMemberList members={roster.members} />

      {status === "cancelled" ? (
        <p className="text-sm text-content-muted">
          Cancellation preserves this frozen roster. It is not regenerated on
          reactivation.
        </p>
      ) : null}
    </div>
  );
}
