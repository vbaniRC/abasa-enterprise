"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  buildSchedulesHref,
  type ScheduleStatusFilter,
} from "@/app/dashboard/schedules/_lib/filterUrl";
import type {
  ScheduleFilterOptions,
  Weekday,
} from "@/app/dashboard/schedules/_lib/types";
import { WEEKDAY_OPTIONS } from "@/app/dashboard/schedules/_lib/weekday";

type ScheduleFiltersProps = {
  options: ScheduleFilterOptions;
  location: string;
  program: string;
  group: string;
  weekday: Weekday | null;
  status: ScheduleStatusFilter;
};

const STATUS_OPTIONS: { label: string; value: ScheduleStatusFilter }[] = [
  { label: "Active", value: "active" },
  { label: "All", value: "all" },
  { label: "Inactive", value: "inactive" },
];

export function ScheduleFilters({
  options,
  location,
  program,
  group,
  weekday,
  status,
}: ScheduleFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const selectedGroupProgramId =
    options.groups.find((item) => item.id === group)?.program_id ?? "";

  const visibleGroups = program
    ? options.groups.filter((item) => item.program_id === program)
    : options.groups;

  function navigate(next: {
    location?: string;
    program?: string;
    group?: string;
    weekday?: Weekday | null;
    status?: ScheduleStatusFilter;
  }) {
    startTransition(() => {
      router.push(
        buildSchedulesHref({
          location: next.location ?? location,
          program: next.program ?? program,
          group: next.group ?? group,
          weekday:
            next.weekday === undefined
              ? weekday ?? undefined
              : next.weekday ?? undefined,
          status: next.status ?? status,
        })
      );
    });
  }

  function clearFilters() {
    startTransition(() => {
      router.push(buildSchedulesHref({ status: "active" }));
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <label className={ui.label}>
          Location
          <select
            className={ui.input}
            value={location}
            aria-label="Filter by location"
            disabled={isPending}
            onChange={(event) =>
              navigate({ location: event.target.value, group })
            }
          >
            <option value="">All Locations</option>
            {options.locations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.active ? item.name : `${item.name} (inactive)`}
              </option>
            ))}
          </select>
        </label>

        <label className={ui.label}>
          Program
          <select
            className={ui.input}
            value={program}
            aria-label="Filter by program"
            disabled={isPending}
            onChange={(event) => {
              const nextProgram = event.target.value;
              const nextGroup =
                nextProgram &&
                group &&
                selectedGroupProgramId &&
                selectedGroupProgramId !== nextProgram
                  ? ""
                  : group;

              navigate({ program: nextProgram, group: nextGroup });
            }}
          >
            <option value="">All Programs</option>
            {options.programs.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <label className={ui.label}>
          Group
          <select
            className={ui.input}
            value={group}
            aria-label="Filter by group"
            disabled={isPending}
            onChange={(event) => navigate({ group: event.target.value })}
          >
            <option value="">All Groups</option>
            {visibleGroups.map((item) => (
              <option key={item.id} value={item.id}>
                {item.program_name
                  ? `${item.name} (${item.program_name})`
                  : item.name}
              </option>
            ))}
          </select>
        </label>

        <label className={ui.label}>
          Weekday
          <select
            className={ui.input}
            value={weekday ?? ""}
            aria-label="Filter by weekday"
            disabled={isPending}
            onChange={(event) => {
              const value = event.target.value;
              navigate({
                weekday: value ? (Number(value) as Weekday) : null,
              });
            }}
          >
            <option value="">All Days</option>
            {WEEKDAY_OPTIONS.map((day) => (
              <option key={day.value} value={day.value}>
                {day.label}
              </option>
            ))}
          </select>
        </label>

        <label className={ui.label}>
          Status
          <select
            className={ui.input}
            value={status}
            aria-label="Filter by status"
            disabled={isPending}
            onChange={(event) =>
              navigate({
                status: event.target.value as ScheduleStatusFilter,
              })
            }
          >
            {STATUS_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={isPending}
          onClick={clearFilters}
        >
          Clear filters
        </button>
        {isPending ? (
          <p className="text-sm text-content-subtle" aria-live="polite">
            Updating…
          </p>
        ) : null}
      </div>
    </div>
  );
}
