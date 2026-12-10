/**
 * Schedule Foundation v1 types.
 *
 * Product contract (preserved, not fully implemented here):
 * - One Schedule = Club + Group + Location + weekday + recurring start/end.
 * - Multiple Groups may share the same Location/weekday/time.
 * - Location overlap must never block Schedule save.
 * - recommended_max_athletes is advisory only; capacity warnings are out of scope.
 * - Coach assignment is not required; create leaves coach_id null.
 * - Attendance / session instances are out of scope.
 *
 * Times are Club-local wall-clock values (no UTC conversion in v1).
 */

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
  program_name: string | null;
  location_id: string;
  location_name: string;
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
  weekday: Weekday;
  start_time: string;
  end_time: string;
  active: boolean;
  notes: string | null;
  coach_id: string | null;
  created_at: string | null;
};

export type ScheduleGroupOption = {
  id: string;
  name: string;
  program_name: string | null;
};

export type ScheduleLocationOption = {
  id: string;
  name: string;
  active: boolean;
};

export type ScheduleActionResult = {
  ok: boolean;
  message: string;
};
