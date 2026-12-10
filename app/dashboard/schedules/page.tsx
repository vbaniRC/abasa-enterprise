import Link from "next/link";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { ScheduleRow } from "@/app/dashboard/schedules/_components/ScheduleRow";
import { getClubSchedules } from "@/app/dashboard/schedules/_lib/data";
import type { ScheduleListItem } from "@/app/dashboard/schedules/_lib/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function SchedulesPage() {
  let schedules: ScheduleListItem[] = [];
  let clubId: string | null = null;
  let loadError: string | null = null;

  try {
    const result = await getClubSchedules();
    schedules = result.schedules;
    clubId = result.clubId;
  } catch {
    loadError = "Unable to load schedules for this club.";
  }

  return (
    <ModuleShell
      eyebrow="Schedules"
      title="Schedules"
      description="Recurring weekly training templates by group, location, day and time."
      action={
        <Link href="/dashboard/schedules/add" className={ui.btnPrimary}>
          Add Schedule
        </Link>
      }
    >
      {!clubId && !loadError ? (
        <ModuleAlert>
          Your profile is not linked to a club yet, so schedules cannot be
          listed.
        </ModuleAlert>
      ) : null}

      {loadError ? <ModuleAlert tone="danger">{loadError}</ModuleAlert> : null}

      <ModuleCard>
        {loadError ? (
          <p className="text-sm text-content-muted">
            Schedule data could not be loaded. Refresh the page or try again
            later.
          </p>
        ) : !clubId ? (
          <p className="text-sm text-content-muted">
            Link your profile to a club before viewing schedules.
          </p>
        ) : (
          <div className="space-y-4">
            {schedules.map((schedule) => (
              <ScheduleRow key={schedule.id} schedule={schedule} />
            ))}

            {schedules.length === 0 ? (
              <p className="text-content-subtle">No schedules found.</p>
            ) : null}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
