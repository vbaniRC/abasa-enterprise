import Link from "next/link";
import { CalendarDaysIcon } from "@heroicons/react/24/outline";

import type { TodaysTrainingSession } from "@/app/dashboard/_lib/todays-training";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";

type TodaysTrainingProps = {
  sessions: TodaysTrainingSession[];
  /** Optional ISO date shown in the section chip (YYYY-MM-DD). */
  todayIso?: string;
};

function statusLabel(status: string) {
  if (status === "scheduled") {
    return "Scheduled";
  }

  return status.charAt(0).toUpperCase() + status.slice(1);
}

function StatusBadge({ status }: { status: string }) {
  const scheduled = status === "scheduled";

  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        scheduled
          ? "border-success/25 bg-success/10 text-success"
          : "border-panel bg-panel-chip text-content-muted"
      }`}
    >
      {statusLabel(status)}
    </span>
  );
}

/** Exported for focused unit coverage of assigned-but-unnamed coaches. */
export function coachSummary(session: TodaysTrainingSession) {
  if (session.coaches.length === 0) {
    return "No coach assigned";
  }

  const names = session.coaches
    .map((coach) => coach.fullName?.trim())
    .filter((name): name is string => Boolean(name));

  if (names.length === 0) {
    return session.coaches.length === 1
      ? "Coach assigned"
      : `${session.coaches.length} coaches assigned`;
  }

  return names.join(", ");
}

function TodaysTrainingRow({ session }: { session: TodaysTrainingSession }) {
  const timeRange = formatScheduleTimeRange(session.startTime, session.endTime);

  return (
    <Link
      href={`/dashboard/training-sessions/${session.id}`}
      className="dashboard-inset flex flex-col gap-2 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-panel-strong hover:bg-panel-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      aria-label={`Open today's training for ${session.groupName} at ${timeRange}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-heading">{timeRange}</span>
        <StatusBadge status={session.status} />
      </div>

      <p className="text-sm text-content">{session.groupName}</p>

      <p className="text-sm text-content-muted">{session.locationName}</p>

      <p className="text-xs text-content-subtle">{coachSummary(session)}</p>
    </Link>
  );
}

/**
 * Presentational Today's Training section.
 * Pass sessions from `getTodaysTraining(clubId)` on the server page.
 */
export function TodaysTraining({ sessions, todayIso }: TodaysTrainingProps) {
  return (
    <section
      aria-label="Today's Training"
      className="dashboard-card dashboard-todays-training rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="dashboard-metric-icon rounded-2xl bg-warning/10 p-3 text-warning">
            <CalendarDaysIcon className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="dashboard-kicker text-sm font-medium uppercase tracking-[0.24em] text-content-faint">
              Schedule
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-heading">
              Today&apos;s Training
            </h2>
          </div>
        </div>
        {todayIso ? (
          <span className="dashboard-chip w-fit rounded-full border border-panel px-4 py-2 text-sm text-content-muted">
            {todayIso}
          </span>
        ) : null}
      </div>

      <div className="mt-8 flex flex-col gap-3">
        {sessions.length > 0 ? (
          sessions.map((session) => (
            <TodaysTrainingRow key={session.id} session={session} />
          ))
        ) : (
          <div className="dashboard-inset rounded-2xl border border-dashed border-panel-strong bg-panel-inset p-6 text-center text-content-subtle">
            No training sessions scheduled for today.
          </div>
        )}
      </div>
    </section>
  );
}
