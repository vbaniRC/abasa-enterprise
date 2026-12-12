import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { getMyAssignedTrainingSessions } from "@/app/dashboard/my-training-sessions/_lib/data";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MyTrainingSessionsPage({
  searchParams,
}: PageProps) {
  const page = Math.max(1, Number(paramValue(searchParams?.page) || "1") || 1);

  let sessions: Awaited<
    ReturnType<typeof getMyAssignedTrainingSessions>
  >["sessions"] = [];
  let hasMore = false;
  let loadError: string | null = null;

  try {
    const result = await getMyAssignedTrainingSessions({ page });
    sessions = result.sessions;
    hasMore = result.hasMore;
  } catch {
    loadError = "Unable to load your assigned training sessions.";
  }

  return (
    <ModuleShell
      eyebrow="Coach"
      title="My Training Sessions"
      description="Sessions you are actively assigned to. Attendance is available from session details."
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {sessions.length === 0 && !loadError ? (
          <p className="text-sm text-content-muted">
            No active Session assignments yet. Your Club manager can assign you
            from Session Details.
          </p>
        ) : null}

        {sessions.length > 0 ? (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>Date</th>
                  <th className={ui.th}>Time</th>
                  <th className={ui.th}>Group</th>
                  <th className={ui.th}>Location</th>
                  <th className={ui.th}>Status</th>
                  <th className={ui.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((session) => (
                  <tr key={session.id} className={ui.tr}>
                    <td className={ui.td}>
                      {formatIsoDateDisplay(session.session_date)}
                    </td>
                    <td className={ui.td}>
                      {formatScheduleTimeRange(
                        session.start_time,
                        session.end_time
                      )}
                    </td>
                    <td className={ui.td}>{session.group_name}</td>
                    <td className={ui.td}>{session.location_name}</td>
                    <td className={ui.td}>
                      {session.status === "scheduled"
                        ? "Scheduled"
                        : "Cancelled"}
                    </td>
                    <td className={ui.td}>
                      <Link
                        href={`/dashboard/my-training-sessions/${session.id}`}
                        className={ui.link}
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {(page > 1 || hasMore) && !loadError ? (
          <div className="mt-6 flex items-center justify-between gap-3">
            {page > 1 ? (
              <Link
                href={`/dashboard/my-training-sessions?page=${page - 1}`}
                className={ui.btnSecondary}
              >
                Previous
              </Link>
            ) : (
              <span />
            )}
            {hasMore ? (
              <Link
                href={`/dashboard/my-training-sessions?page=${page + 1}`}
                className={ui.btnSecondary}
              >
                Next
              </Link>
            ) : null}
          </div>
        ) : null}
      </ModuleCard>
    </ModuleShell>
  );
}
