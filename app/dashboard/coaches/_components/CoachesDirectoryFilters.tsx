"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import {
  coachesDirectoryHref,
  type CoachDirectoryFilters,
  type CoachFilterOption,
  type CoachGroupFilterOption,
  type CoachStatusFilter,
} from "@/app/dashboard/coaches/_lib/coach-directory";

const STATUS_OPTIONS: Array<{ label: string; value: CoachStatusFilter }> = [
  { label: "all", value: "all" },
  { label: "Active", value: "active" },
  { label: "Inactive", value: "inactive" },
];

export function CoachesDirectoryFilters({
  filters,
  programs,
  groups,
}: {
  filters: CoachDirectoryFilters;
  programs: CoachFilterOption[];
  groups: CoachGroupFilterOption[];
}) {
  const staff = useCoachTerminology();
  const router = useRouter();
  const [search, setSearch] = useState(filters.search);
  const [seenSearch, setSeenSearch] = useState(filters.search);
  const visibleGroups = filters.program
    ? groups.filter((group) => group.programId === filters.program)
    : groups;

  if (filters.search !== seenSearch) {
    setSeenSearch(filters.search);
    setSearch(filters.search);
  }

  function go(next: CoachDirectoryFilters) {
    router.push(coachesDirectoryHref(next));
  }

  return (
    <div className="grid gap-4">
      <form
        method="get"
        className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          go({
            ...filters,
            search: search.trim(),
          });
        }}
      >
        <div>
          <label className={ui.label} htmlFor="coach-directory-search">
            {staff.search}
          </label>
          <input
            id="coach-directory-search"
            name="q"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={ui.input}
            autoComplete="off"
            placeholder="First name, last name, or full name"
          />
        </div>
        <button type="submit" className={ui.btnSecondary}>
          Search
        </button>
      </form>

      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Filter by status"
      >
        {STATUS_OPTIONS.map((status) => {
          const selected = status.value === filters.status;
          return (
            <button
              key={status.value}
              type="button"
              aria-pressed={selected}
              onClick={() => go({ ...filters, status: status.value })}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                selected
                  ? "ui-btn-primary border-transparent"
                  : "border-panel text-content-muted hover:border-panel-strong hover:text-heading"
              }`}
            >
              {status.value === "all" ? staff.all : status.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className={ui.label}>
          Program
          <select
            className={ui.input}
            value={filters.program}
            aria-label="Filter by program"
            onChange={(event) => {
              const program = event.target.value;
              const groupStillValid = visibleGroups.some(
                (group) =>
                  group.id === filters.group &&
                  (!program || group.programId === program)
              );
              go({
                ...filters,
                program,
                group: groupStillValid ? filters.group : "",
              });
            }}
          >
            <option value="">All programs</option>
            {programs.map((program) => (
              <option key={program.id} value={program.id}>
                {program.name}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.label}>
          Group
          <select
            className={ui.input}
            value={filters.group}
            aria-label="Filter by group"
            onChange={(event) =>
              go({
                ...filters,
                group: event.target.value,
              })
            }
          >
            <option value="">All groups</option>
            {visibleGroups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() =>
            go({ search: "", status: "all", program: "", group: "" })
          }
        >
          Reset filters
        </button>
      </div>
    </div>
  );
}
