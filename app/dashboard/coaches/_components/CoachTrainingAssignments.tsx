import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import type { CoachProfileAssignmentItem } from "@/app/dashboard/coaches/_lib/coach-profile-assignments";
import type { CoachProfileAssignmentsResult } from "@/app/dashboard/coaches/_lib/coach-profile-assignment-actions";

function AssignmentList({
  items,
  emptyLabel,
}: {
  items: CoachProfileAssignmentItem[];
  emptyLabel: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-content-muted">{emptyLabel}</p>;
  }

  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li
          key={item.id}
          className="rounded-2xl border border-panel bg-panel-inset p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="break-words font-semibold text-heading">{item.name}</p>
              <p className="mt-1 break-words text-sm text-content-muted">
                {item.scheduleLabel}
              </p>
            </div>
            <p className="shrink-0 text-sm font-medium text-content">
              {item.statusLabel}
            </p>
          </div>
          <p className="mt-3">
            <Link
              href={item.href}
              className={`${ui.link} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50`}
            >
              Open {item.name}
            </Link>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function CoachTrainingAssignments({
  coachId,
  programsLabel,
  groupsLabel,
  result,
}: {
  coachId: string;
  programsLabel: string;
  groupsLabel: string;
  result: CoachProfileAssignmentsResult;
}) {
  return (
    <ModuleCard
      title="Training Assignments"
      description="Existing schedule slots and session assignments for this coach. This profile does not assign or revoke coaches."
    >
      <dl className="mb-5 grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Programs
          </dt>
          <dd className="mt-1 break-words font-semibold text-heading">
            {programsLabel}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
            Groups
          </dt>
          <dd className="mt-1 break-words font-semibold text-heading">
            {groupsLabel}
          </dd>
        </div>
      </dl>

      {result.ok === true ? (
        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-heading">
              Recurring schedule
            </h3>
            <div className="mt-3">
              <AssignmentList
                items={result.schedules}
                emptyLabel="No active schedule slots for this coach contact."
              />
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-heading">
              Training sessions
            </h3>
            <div className="mt-3">
              <AssignmentList
                items={result.sessions}
                emptyLabel={
                  result.linkedLogin
                    ? "No upcoming training session assignments for this login."
                    : "No login linked, so session assignments cannot be listed."
                }
              />
            </div>
          </div>
        </div>
      ) : (
        <p className="text-sm text-content-muted">{result.message}</p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <Link
          href={`/dashboard/coaches/${coachId}/schedule`}
          className={`${ui.btnSecondary} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50`}
        >
          Open coach schedule
        </Link>
        <Link
          href="/dashboard/training-sessions"
          className={`${ui.btnSecondary} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50`}
        >
          Open training sessions
        </Link>
      </div>
    </ModuleCard>
  );
}
