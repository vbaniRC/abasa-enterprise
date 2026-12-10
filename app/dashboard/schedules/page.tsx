import Link from "next/link";
import { redirect } from "next/navigation";

import {
  ModuleAlert,
  ModuleCard,
  ModuleShell,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import { LocationDayCapacitySummary } from "@/app/dashboard/schedules/_components/LocationDayCapacitySummary";
import { ScheduleFilters } from "@/app/dashboard/schedules/_components/ScheduleFilters";
import { ScheduleRow } from "@/app/dashboard/schedules/_components/ScheduleRow";
import {
  getClubSchedules,
  schedulesFiltersNeedRedirect,
} from "@/app/dashboard/schedules/_lib/data";
import { buildSchedulesHref } from "@/app/dashboard/schedules/_lib/filterUrl";
import type { SchedulesListResult } from "@/app/dashboard/schedules/_lib/types";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = {
  searchParams?: Record<string, string | string[] | undefined>;
};

function paramValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SchedulesPage({ searchParams }: PageProps) {
  const requested = {
    location: paramValue(searchParams?.location),
    program: paramValue(searchParams?.program),
    group: paramValue(searchParams?.group),
    weekday: paramValue(searchParams?.weekday),
    status: paramValue(searchParams?.status),
  };

  let result: SchedulesListResult | null = null;
  let loadError: string | null = null;

  try {
    result = await getClubSchedules(requested);
  } catch {
    loadError = "Unable to load schedules for this club.";
  }

  if (result && schedulesFiltersNeedRedirect(requested, result.filters)) {
    redirect(
      buildSchedulesHref({
        location: result.filters.location,
        program: result.filters.program,
        group: result.filters.group,
        weekday: result.filters.weekday ?? undefined,
        status: result.filters.status,
      })
    );
  }

  const clubId = result?.clubId ?? null;
  const daySections = result?.daySections ?? [];
  const filters = result?.filters;
  const filterOptions = result?.filterOptions ?? {
    locations: [],
    programs: [],
    groups: [],
  };

  return (
    <ModuleShell
      eyebrow="Schedules"
      title="Schedules"
      description="Recurring weekly training templates by group, location, day and time. Capacity estimates are advisory and never block save."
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

      {clubId && filters ? (
        <ModuleCard title="Filters" description="Filter by venue, program, group, day and status.">
          <ScheduleFilters
            options={filterOptions}
            location={filters.location}
            program={filters.program}
            group={filters.group}
            weekday={filters.weekday}
            status={filters.status}
          />
        </ModuleCard>
      ) : null}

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
        ) : daySections.length === 0 ? (
          <p className="text-content-subtle">
            No schedules match the current filters.
          </p>
        ) : (
          <div className="space-y-8">
            {result?.capacityUnavailable ? (
              <ModuleAlert tone="warning">
                Capacity unavailable. Schedule rows remain visible. Capacity
                estimates use current active group assignments, not attendance
                history.
              </ModuleAlert>
            ) : null}

            {result?.athletesUnavailable ? (
              <ModuleAlert tone="warning">
                Active athlete counts are unavailable for this load.
              </ModuleAlert>
            ) : null}

            {daySections.map((section) => (
              <section
                key={section.weekday}
                aria-labelledby={`schedule-day-${section.weekday}`}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-end justify-between gap-2 border-b border-panel pb-2">
                  <h2
                    id={`schedule-day-${section.weekday}`}
                    className="text-lg font-semibold text-heading"
                  >
                    {weekdayLabel(section.weekday)}
                  </h2>
                  <p className="text-sm text-content-subtle">
                    {section.schedules.length} schedule
                    {section.schedules.length === 1 ? "" : "s"}
                  </p>
                </div>

                {section.capacitySummaries.length > 0 ? (
                  <div className="space-y-3">
                    {section.capacitySummaries.map((summary) => (
                      <LocationDayCapacitySummary
                        key={`${summary.location_id}:${summary.weekday}`}
                        summary={summary}
                      />
                    ))}
                  </div>
                ) : null}

                {filters?.status === "inactive" &&
                section.capacitySummaries.length > 0 ? (
                  <p className="text-xs text-content-subtle">
                    Capacity summaries remain based on active schedules for this
                    Location/day. Inactive schedules are excluded from peak
                    occupancy.
                  </p>
                ) : null}

                <div className="space-y-4">
                  {section.schedules.map((schedule) => (
                    <ScheduleRow key={schedule.id} schedule={schedule} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </ModuleCard>
    </ModuleShell>
  );
}
