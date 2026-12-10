import Link from "next/link";

import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import type { TrainingSessionListItem } from "@/app/dashboard/training-sessions/_lib/types";

type TrainingSessionRowProps = {
  session: TrainingSessionListItem;
};

function StatusBadge({ status }: { status: TrainingSessionListItem["status"] }) {
  const scheduled = status === "scheduled";

  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        scheduled
          ? "border-success/25 bg-success/10 text-success"
          : "border-panel bg-panel-chip text-content-muted"
      }`}
    >
      {scheduled ? "Scheduled" : "Cancelled"}
    </span>
  );
}

export function TrainingSessionRow({ session }: TrainingSessionRowProps) {
  return (
    <Link
      href={`/dashboard/training-sessions/${session.id}`}
      className="flex flex-col gap-2 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-panel-strong hover:bg-panel-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      aria-label={`Open training session on ${formatIsoDateDisplay(session.session_date)}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-heading">
          {formatIsoDateDisplay(session.session_date)}
        </span>
        <span className="text-sm text-content-muted">
          {weekdayLabel(session.weekday)}
        </span>
        <StatusBadge status={session.status} />
      </div>

      <p className="text-sm text-content">
        {formatScheduleTimeRange(session.start_time, session.end_time)}
      </p>

      <p className="text-sm text-content-muted">
        {session.group_name}
        {session.program_name ? ` · ${session.program_name}` : ""}
      </p>

      <p className="text-xs text-content-subtle">
        {session.location_active
          ? session.location_name
          : `${session.location_name} (inactive)`}
      </p>
    </Link>
  );
}
