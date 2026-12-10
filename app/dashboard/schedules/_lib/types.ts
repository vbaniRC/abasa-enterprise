/**
 * Schedule Foundation + UX v2 types.
 *
 * Capacity is advisory only — never blocks Schedule save.
 * Peak occupancy uses unique active Members across simultaneous Groups
 * at the same Location/weekday (half-open intervals).
 */

import type { CapacityComputationResult } from "@/app/dashboard/schedules/_lib/capacity";
import type { ScheduleStatusFilter } from "@/app/dashboard/schedules/_lib/filterUrl";

/** Weekday stored as 1=Monday … 7=Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type ScheduleListItem = {
  id: string;
  weekday: Weekday;
  start_time: string;
  end_time: string;
  active: boolean;
  notes: string | null;
  group_id: string;
  group_name: string;
  program_id: string | null;
  program_name: string | null;
  location_id: string;
  location_name: string;
  location_active: boolean;
  recommended_max_athletes: number | null;
  /** Active Members assigned to this Group, or null when unavailable. */
  active_athlete_count: number | null;
};

export type ScheduleDetail = {
  id: string;
  club_id: string;
  group_id: string;
  group_name: string;
  program_id: string | null;
  program_name: string | null;
  location_id: string;
  location_name: string;
  location_active: boolean;
  recommended_max_athletes: number | null;
  weekday: Weekday;
  start_time: string;
  end_time: string;
  active: boolean;
  notes: string | null;
  coach_id: string | null;
  created_at: string | null;
  active_athlete_count: number | null;
  capacity: CapacityComputationResult | null;
  capacityUnavailable: boolean;
};

export type ScheduleGroupOption = {
  id: string;
  name: string;
  program_id: string | null;
  program_name: string | null;
};

export type ScheduleLocationOption = {
  id: string;
  name: string;
  active: boolean;
};

export type ScheduleProgramOption = {
  id: string;
  name: string;
};

export type ScheduleFilterOptions = {
  locations: ScheduleLocationOption[];
  programs: ScheduleProgramOption[];
  groups: ScheduleGroupOption[];
};

export type LocationDayCapacitySummary = {
  location_id: string;
  location_name: string;
  location_active: boolean;
  weekday: Weekday;
  capacity: CapacityComputationResult;
};

export type ScheduleDaySection = {
  weekday: Weekday;
  schedules: ScheduleListItem[];
  capacitySummaries: LocationDayCapacitySummary[];
};

export type SchedulesListResult = {
  clubId: string | null;
  schedules: ScheduleListItem[];
  daySections: ScheduleDaySection[];
  filters: {
    location: string;
    program: string;
    group: string;
    weekday: Weekday | null;
    status: ScheduleStatusFilter;
  };
  filterOptions: ScheduleFilterOptions;
  capacityUnavailable: boolean;
  athletesUnavailable: boolean;
};

export type ScheduleActionResult = {
  ok: boolean;
  message: string;
};
