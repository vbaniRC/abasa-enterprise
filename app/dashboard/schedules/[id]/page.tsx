import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  getClubScheduleById,
  isValidScheduleId,
} from "@/app/dashboard/schedules/_lib/data";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import type { ScheduleDetail } from "@/app/dashboard/schedules/_lib/types";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ScheduleDetailsPageProps = {
  params: {
    id: string;
  };
};

function MetadataRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="text-sm text-heading">{value}</p>
    </div>
  );
}

export default async function ScheduleDetailsPage({
  params,
}: ScheduleDetailsPageProps) {
  if (!isValidScheduleId(params.id)) {
    notFound();
  }

  let schedule: ScheduleDetail | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubScheduleById(params.id);
    schedule = result?.schedule ?? null;
  } catch {
    loadError = "Unable to load this schedule.";
  }

  if (!loadError && !schedule) {
    notFound();
  }

  const title = schedule
    ? `${weekdayLabel(schedule.weekday)} · ${formatScheduleTimeRange(
        schedule.start_time,
        schedule.end_time
      )}`
    : "Schedule Details";

  return (
    <ModuleShell
      eyebrow="Schedules"
      title={title}
      description="Review the recurring weekly template for this group and location."
      backHref="/dashboard/schedules"
      backLabel="Back to schedules"
      action={
        schedule ? (
          <Link
            href={`/dashboard/schedules/${schedule.id}/edit`}
            className={ui.btnPrimary}
          >
            Edit schedule
          </Link>
        ) : null
      }
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError || !schedule ? (
          <p className="text-sm text-content-muted">
            Schedule data could not be loaded. Refresh the page or return to the
            schedules list.
          </p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  schedule.active
                    ? "border-success/25 bg-success/10 text-success"
                    : "border-panel bg-panel-chip text-content-muted"
                }`}
              >
                {schedule.active ? "Active" : "Inactive"}
              </span>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <MetadataRow label="Group" value={schedule.group_name} />
              <MetadataRow
                label="Program"
                value={schedule.program_name ?? "—"}
              />
              <MetadataRow
                label="Location"
                value={
                  schedule.location_active
                    ? schedule.location_name
                    : `${schedule.location_name} (inactive)`
                }
              />
              <MetadataRow
                label="Weekday"
                value={weekdayLabel(schedule.weekday)}
              />
              <MetadataRow
                label="Time"
                value={formatScheduleTimeRange(
                  schedule.start_time,
                  schedule.end_time
                )}
              />
            </div>

            {schedule.notes ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
                  Notes
                </p>
                <p className="whitespace-pre-wrap text-sm text-content">
                  {schedule.notes}
                </p>
              </div>
            ) : null}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
