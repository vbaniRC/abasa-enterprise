import { MemberAvatar } from "@/components/member/MemberAvatar";
import { CoachRowActions } from "@/app/dashboard/coaches/_components/CoachRowActions";
import {
  coachActivityLabel,
  coachAccessLabel,
  loginLinkLabel,
  memberLinkLabel,
} from "@/app/dashboard/coaches/_lib/coach-identity";
import type { CoachDirectoryRow } from "@/app/dashboard/coaches/_lib/coach-input";

function Indicator({ children }: { children: string }) {
  return (
    <span className="inline-flex rounded-full border border-panel px-2.5 py-1 text-xs font-medium text-content">
      {children}
    </span>
  );
}

function directoryAssignmentLabel(
  label: string,
  emptyLabel: string
) {
  return label === "No linked login" ? emptyLabel : label;
}

function assignmentSummary(coach: CoachDirectoryRow) {
  const programs = directoryAssignmentLabel(coach.programsLabel, "No programs");
  const groups = directoryAssignmentLabel(coach.groupsLabel, "No groups");
  if (programs === groups) {
    return programs;
  }
  return `${programs} · ${groups}`;
}

function CoachIdentityIndicators({ coach }: { coach: CoachDirectoryRow }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Indicator>{coachActivityLabel(coach.active)}</Indicator>
      <Indicator>{memberLinkLabel(coach.linkedMember)}</Indicator>
      <Indicator>{loginLinkLabel(coach.linkedLogin)}</Indicator>
    </div>
  );
}

export function CoachesDirectoryList({
  coaches,
  canWrite,
  canDelete,
}: {
  coaches: CoachDirectoryRow[];
  canWrite: boolean;
  canDelete: boolean;
}) {
  return (
    <>
      <div className="mt-6 grid gap-3 lg:hidden">
        {coaches.map((coach) => {
          const name = `${coach.firstName} ${coach.lastName}`.trim();
          return (
            <article
              key={coach.id}
              className="rounded-3xl border border-panel bg-panel-soft p-4"
            >
              <div className="flex items-start gap-3">
                <MemberAvatar
                  firstName={coach.firstName}
                  lastName={coach.lastName}
                  photoUrl={coach.photoUrl}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-base font-semibold text-heading">
                    {name}
                  </h3>
                  <p className="mt-1 break-words text-sm text-content-muted">
                    {coach.email || "No email"}
                  </p>
                  <p className="mt-1 text-sm text-content-muted">
                    {coach.phone || "No phone"}
                  </p>
                </div>
              </div>
              <div className="mt-3">
                <CoachIdentityIndicators coach={coach} />
              </div>
              <p className="mt-3 text-sm text-content-muted">
                {assignmentSummary(coach)}
              </p>
              <p className="mt-1 text-sm text-content-muted">
                Coach access: {coachAccessLabel(coach.coachAccess)}
              </p>
              <div className="mt-3">
                <CoachRowActions
                  coachId={coach.id}
                  coachName={name}
                  active={coach.active}
                  canWrite={canWrite}
                  canDelete={canDelete}
                />
              </div>
            </article>
          );
        })}
      </div>

      <div className="mt-6 hidden overflow-x-auto rounded-3xl border border-panel lg:block">
        <table className="w-full text-left">
          <thead className="bg-panel-soft text-xs uppercase tracking-[0.18em] text-content-subtle">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Contact</th>
              <th className="px-4 py-3 font-medium">Programs</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Linked Member</th>
              <th className="px-4 py-3 font-medium">Linked login</th>
              <th className="px-4 py-3 font-medium">Coach access</th>
              <th className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {coaches.map((coach) => {
              const name = `${coach.firstName} ${coach.lastName}`.trim();
              return (
                <tr key={coach.id} className="border-t border-panel">
                  <td className="px-4 py-3 text-sm text-content">
                    <div className="flex items-center gap-3">
                      <MemberAvatar
                        firstName={coach.firstName}
                        lastName={coach.lastName}
                        photoUrl={coach.photoUrl}
                        size="sm"
                      />
                      <span className="whitespace-nowrap font-medium text-heading">{name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    <div>{coach.email || "No email"}</div>
                    <div className="text-content-muted">
                      {coach.phone || "No phone"}
                    </div>
                  </td>
                  <td className="min-w-[8.5rem] px-4 py-3 text-sm text-content">
                    {directoryAssignmentLabel(coach.programsLabel, "No programs") ===
                    directoryAssignmentLabel(coach.groupsLabel, "No groups") ? (
                      directoryAssignmentLabel(coach.programsLabel, "No programs")
                    ) : (
                      <>
                        <div>
                          {directoryAssignmentLabel(coach.programsLabel, "No programs")}
                        </div>
                        <div className="text-content-muted">
                          {directoryAssignmentLabel(coach.groupsLabel, "No groups")}
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    {coachActivityLabel(coach.active)}
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    {memberLinkLabel(coach.linkedMember)}
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    {loginLinkLabel(coach.linkedLogin)}
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    {coachAccessLabel(coach.coachAccess)}
                  </td>
                  <td className="px-4 py-3 text-sm text-content">
                    <CoachRowActions
                      coachId={coach.id}
                      coachName={name}
                      active={coach.active}
                      canWrite={canWrite}
                      canDelete={canDelete}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
