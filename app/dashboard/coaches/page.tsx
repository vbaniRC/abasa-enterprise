import { redirect } from "next/navigation";

import { ModuleCard, ModuleShell } from "@/app/dashboard/_components/ModuleShell";
import { CoachesDirectoryActions } from "@/app/dashboard/coaches/_components/CoachesDirectoryActions";
import { CoachesDirectoryFilters } from "@/app/dashboard/coaches/_components/CoachesDirectoryFilters";
import { CoachRowActions } from "@/app/dashboard/coaches/_components/CoachRowActions";
import { coachesDirectoryHref } from "@/app/dashboard/coaches/_lib/coach-directory";
import { listCoachDirectory } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";
import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MemberAvatar } from "@/components/member/MemberAvatar";
import {
  coachAccessLabel,
  linkedYesNo,
} from "@/app/dashboard/coaches/_lib/coach-identity";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CoachesPage({ searchParams }: PageProps) {
  const directory = await listCoachDirectory({
    q: paramValue(searchParams?.q),
    status: paramValue(searchParams?.status),
    program: paramValue(searchParams?.program),
    group: paramValue(searchParams?.group),
  });

  if (!isFailure(directory)) {
    const requestedProgram = paramValue(searchParams?.program)?.trim() ?? "";
    const requestedGroup = paramValue(searchParams?.group)?.trim() ?? "";
    if (
      requestedProgram !== directory.filters.program ||
      requestedGroup !== directory.filters.group
    ) {
      redirect(coachesDirectoryHref(directory.filters));
    }
  }

  return (
    <ModuleShell
      eyebrow="Coaches"
      title="Coaches"
      description="Coach contacts for this club. A contact is not a login account."
      heroOverflowVisible
      action={
        isFailure(directory) ? null : (
          <CoachesDirectoryActions filters={directory.filters} />
        )
      }
    >
      {isFailure(directory) ? (
        <ModuleCard title="Coach management">
          <p className="text-content-muted">{directory.message}</p>
        </ModuleCard>
      ) : (
        <ModuleCard title="Directory">
          <CoachesDirectoryFilters
            filters={directory.filters}
            programs={directory.programs}
            groups={directory.groups}
          />
          <p className="mt-4 text-sm text-content-muted">
            {directory.total === 1
              ? "1 coach"
              : `${directory.total} coaches`}
          </p>
          {directory.coaches.length === 0 ? (
            <p className="mt-6 text-sm text-content-subtle">
              {directory.filters.search ||
              directory.filters.status !== "all" ||
              directory.filters.program ||
              directory.filters.group
                ? "No matching coaches."
                : "No coaches in this club."}
            </p>
          ) : (
            <div className={`${ui.tableWrap} mt-6`}>
              <table className={ui.table}>
                <thead className={ui.thead}>
                  <tr>
                    <th className={ui.th}>Name</th>
                    <th className={ui.th}>Email</th>
                    <th className={ui.th}>Phone</th>
                    <th className={ui.th}>Programs</th>
                    <th className={ui.th}>Groups</th>
                    <th className={ui.th}>Status</th>
                    <th className={ui.th}>Linked Member</th>
                    <th className={ui.th}>Linked login</th>
                    <th className={ui.th}>Coach access</th>
                    <th className={ui.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.coaches.map((coach) => (
                    <tr key={coach.id} className={ui.tr}>
                      <td className={ui.td}>
                        <div className="flex items-center gap-3">
                          <MemberAvatar
                            firstName={coach.firstName}
                            lastName={coach.lastName}
                            photoUrl={coach.photoUrl}
                            size="sm"
                          />
                          <span>
                            {coach.firstName} {coach.lastName}
                          </span>
                        </div>
                      </td>
                      <td className={ui.td}>{coach.email || "No email"}</td>
                      <td className={ui.td}>{coach.phone || "No phone"}</td>
                      <td className={ui.td}>{coach.programsLabel}</td>
                      <td className={ui.td}>{coach.groupsLabel}</td>
                      <td className={ui.td}>
                        {coach.active ? "Active" : "Inactive"}
                      </td>
                      <td className={ui.td}>{linkedYesNo(coach.linkedMember)}</td>
                      <td className={ui.td}>{linkedYesNo(coach.linkedLogin)}</td>
                      <td className={ui.td}>{coachAccessLabel(coach.coachAccess)}</td>
                      <td className={ui.td}>
                        <CoachRowActions
                          coachId={coach.id}
                          coachName={`${coach.firstName} ${coach.lastName}`.trim()}
                          active={coach.active}
                          canWrite={directory.canWrite}
                          canDelete={directory.canDelete}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!directory.canWrite ? (
            <p className="mt-4 text-sm text-warning">
              {COACH_MANAGEMENT_PREPARED_MESSAGE}
            </p>
          ) : null}
        </ModuleCard>
      )}
    </ModuleShell>
  );
}
