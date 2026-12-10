import { notFound } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { EditScheduleForm } from "@/app/dashboard/schedules/_components/EditScheduleForm";
import {
  getClubScheduleById,
  getScheduleFormOptions,
  isValidScheduleId,
} from "@/app/dashboard/schedules/_lib/data";
import type {
  ScheduleDetail,
  ScheduleGroupOption,
  ScheduleLocationOption,
} from "@/app/dashboard/schedules/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type EditSchedulePageProps = {
  params: {
    id: string;
  };
};

export default async function EditSchedulePage({
  params,
}: EditSchedulePageProps) {
  if (!isValidScheduleId(params.id)) {
    notFound();
  }

  let schedule: ScheduleDetail | null = null;
  let groups: ScheduleGroupOption[] = [];
  let locations: ScheduleLocationOption[] = [];
  let loadError: string | null = null;

  try {
    const result = await getClubScheduleById(params.id);
    schedule = result?.schedule ?? null;

    if (schedule) {
      const options = await getScheduleFormOptions({
        includeLocationId: schedule.location_id,
      });
      groups = options.groups;
      locations = options.locations;
    }
  } catch {
    loadError = "Unable to load this schedule.";
  }

  if (!loadError && !schedule) {
    notFound();
  }

  return (
    <ModuleShell
      eyebrow="Schedules"
      title="Edit Schedule"
      description="Update the recurring weekly template or deactivate it without deleting it."
      backHref={`/dashboard/schedules/${params.id}`}
      backLabel="Back to schedule"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard className="max-w-xl">
        {loadError || !schedule ? (
          <p className="text-sm text-content-muted">
            Schedule data could not be loaded. Refresh the page or return to the
            schedule details.
          </p>
        ) : (
          <EditScheduleForm
            schedule={schedule}
            groups={groups}
            locations={locations}
          />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
