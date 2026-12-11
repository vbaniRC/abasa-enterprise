import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { listAttendanceSessions } from "@/app/dashboard/training-sessions/_lib/data";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AttendancePage() {
  let sessions: Awaited<ReturnType<typeof listAttendanceSessions>> = [];
  let loadError: string | null = null;

  try {
    sessions = await listAttendanceSessions();
  } catch {
    loadError = "Unable to load training sessions for attendance.";
  }

  return (
    <ModuleShell
      eyebrow="Attendance"
      title="Attendance"
      description="Open a prepared training session to record Present, Absent, or Justified marks."
    >
      {loadError ? <ModuleAlert>{loadError}</ModuleAlert> : null}

      <ModuleCard
        title="Prepared sessions"
        description="Attendance is recorded on dated training sessions after the roster is prepared."
      >
        {sessions.length === 0 && !loadError ? (
          <p className="text-sm text-content-muted">
            No prepared training sessions are available yet. Prepare a session
            roster from Training Sessions first.
          </p>
        ) : (
          <ul className="divide-y divide-panel">
            {sessions.map((session) => {
              const completion =
                session.roster_count === 0
                  ? "0 / 0"
                  : `${session.marked_count} / ${session.roster_count}`;

              return (
                <li
                  key={session.id}
                  className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-heading">
                      {formatIsoDateDisplay(session.session_date)} ·{" "}
                      {weekdayLabel(session.weekday)}
                    </p>
                    <p className="text-sm text-content-muted">
                      {formatScheduleTimeRange(
                        session.start_time,
                        session.end_time
                      )}{" "}
                      · {session.group_name} · {session.location_name}
                    </p>
                    <p className="text-xs uppercase tracking-[0.14em] text-content-subtle">
                      {session.status} · marked {completion}
                    </p>
                  </div>
                  <Link
                    href={`/dashboard/training-sessions/${session.id}`}
                    className={`${ui.btnSecondary} shrink-0`}
                  >
                    Open session
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
