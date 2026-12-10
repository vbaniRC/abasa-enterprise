import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
} from "@/app/dashboard/_components/ModuleShell";
import { AddScheduleForm } from "@/app/dashboard/schedules/_components/AddScheduleForm";
import { getScheduleFormOptions } from "@/app/dashboard/schedules/_lib/data";
import type {
  ScheduleGroupOption,
  ScheduleLocationOption,
} from "@/app/dashboard/schedules/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AddSchedulePage() {
  let groups: ScheduleGroupOption[] = [];
  let locations: ScheduleLocationOption[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getScheduleFormOptions();
    groups = result.groups;
    locations = result.locations.filter((location) => location.active);
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load groups and locations for schedule creation.";
  }

  return (
    <ModuleShell
      eyebrow="Schedules"
      title="Add Schedule"
      description="Create a recurring weekly template for one group at one location."
      backHref="/dashboard/schedules"
      backLabel="Back to schedules"
    >
      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so schedules cannot be
          created.
        </ModuleAlert>
      ) : null}

      <ModuleCard className="max-w-xl">
        {loadError ? (
          <p className="text-sm text-content-muted">
            Form options could not be loaded. Refresh the page or try again
            later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before creating schedules.
          </p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-content-muted">
            Create a group before adding schedules.
          </p>
        ) : locations.length === 0 ? (
          <p className="text-sm text-content-muted">
            Create an active location before adding schedules.
          </p>
        ) : (
          <AddScheduleForm groups={groups} locations={locations} />
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
