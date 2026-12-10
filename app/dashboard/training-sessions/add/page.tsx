import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { CreateTrainingSessionForm } from "@/app/dashboard/training-sessions/_components/CreateTrainingSessionForm";
import {
  getScheduleSessionSource,
  isValidScheduleId,
} from "@/app/dashboard/training-sessions/_lib/data";
import type { ScheduleSessionSource } from "@/app/dashboard/training-sessions/_lib/types";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type AddTrainingSessionPageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(
  value: string | string[] | undefined
): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

export default async function AddTrainingSessionPage({
  searchParams,
}: AddTrainingSessionPageProps) {
  const scheduleId = paramValue(searchParams?.schedule)?.trim() ?? "";

  if (!scheduleId || !isValidScheduleId(scheduleId)) {
    notFound();
  }

  let schedule: ScheduleSessionSource | null = null;
  let loadError: string | null = null;

  try {
    const result = await getScheduleSessionSource(scheduleId);
    schedule = result?.schedule ?? null;
  } catch {
    loadError = "Unable to load this schedule.";
  }

  if (!loadError && !schedule) {
    notFound();
  }

  const title = schedule
    ? `Create session · ${weekdayLabel(schedule.weekday)} ${formatScheduleTimeRange(
        schedule.start_time,
        schedule.end_time
      )}`
    : "Create training session";

  return (
    <ModuleShell
      eyebrow="Training Sessions"
      title={title}
      description="Create one dated occurrence from an active recurring schedule. Values are snapshotted at save time."
      backHref={`/dashboard/schedules/${scheduleId}`}
      backLabel="Back to schedule"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      {schedule && !schedule.active ? (
        <ModuleAlert tone="danger">
          This schedule is inactive. New training sessions can only be created
          from active schedules. Existing sessions remain viewable.
        </ModuleAlert>
      ) : null}

      {schedule && !schedule.location_active ? (
        <ModuleAlert>
          This schedule&apos;s location is inactive. Creation is still allowed
          while the schedule remains active; the inactive location label is
          preserved on the session.
        </ModuleAlert>
      ) : null}

      <ModuleCard className="max-w-xl">
        {loadError || !schedule ? (
          <p className="text-sm text-content-muted">
            Schedule data could not be loaded. Return to the schedule and try
            again.
          </p>
        ) : !schedule.active ? (
          <div className="space-y-4">
            <p className="text-sm text-content-muted">
              Reactivate the schedule before creating a new training session.
            </p>
            <Link
              href={`/dashboard/schedules/${schedule.id}/edit`}
              className={ui.btnSecondary}
            >
              Open schedule edit
            </Link>
          </div>
        ) : (
          <CreateTrainingSessionForm schedule={schedule} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
