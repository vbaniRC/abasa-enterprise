import Link from "next/link";

import { ScheduleActionsMenu } from "@/app/dashboard/schedules/_components/ScheduleActionsMenu";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import type { ScheduleListItem } from "@/app/dashboard/schedules/_lib/types";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

type ScheduleRowProps = {
  schedule: ScheduleListItem;
};

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        active
          ? "border-success/25 bg-success/10 text-success"
          : "border-panel bg-panel-chip text-content-muted"
      }`}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

function athleteLabel(count: number | null) {
  if (count == null) {
    return "Active athletes: unavailable";
  }

  return `Active athletes: ${count}`;
}

export function ScheduleRow({ schedule }: ScheduleRowProps) {
  const day = weekdayLabel(schedule.weekday);
  const timeRange = formatScheduleTimeRange(
    schedule.start_time,
    schedule.end_time
  );
  const label = `${day} ${timeRange} · ${schedule.group_name}`;

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-panel bg-panel-inset p-4 transition hover:border-panel-strong hover:bg-panel-soft">
      <Link
        href={`/dashboard/schedules/${schedule.id}`}
        className="min-w-0 flex-1 rounded-xl text-heading transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label={`Open details for ${label}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium">
            {day} · {timeRange}
          </span>
          <StatusBadge active={schedule.active} />
        </div>

        <p className="mt-1 truncate text-sm text-content-muted">
          {schedule.group_name}
          {schedule.program_name ? ` · ${schedule.program_name}` : ""}
        </p>

        <p className="mt-2 text-xs text-content-subtle">
          {schedule.location_name}
          {!schedule.location_active ? " (inactive)" : ""}
          {schedule.notes ? " · Notes" : ""}
        </p>

        <p className="mt-2 text-xs font-medium text-content-muted">
          {athleteLabel(schedule.active_athlete_count)}
        </p>
      </Link>

      <ScheduleActionsMenu scheduleId={schedule.id} label={label} />
    </div>
  );
}
