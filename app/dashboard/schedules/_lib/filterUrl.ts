import type { Weekday } from "@/app/dashboard/schedules/_lib/types";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";

export type ScheduleStatusFilter = "active" | "all" | "inactive";

export type SchedulesFilterParams = {
  location?: string;
  program?: string;
  group?: string;
  weekday?: number | string;
  status?: ScheduleStatusFilter;
};

export function parseScheduleStatus(
  value: string | undefined
): ScheduleStatusFilter {
  if (value === "all" || value === "inactive" || value === "active") {
    return value;
  }

  return "active";
}

export function parseScheduleWeekday(
  value: string | undefined
): Weekday | null {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return isWeekday(parsed) ? parsed : null;
}

export function buildSchedulesHref(params: SchedulesFilterParams): string {
  const query = new URLSearchParams();

  if (params.location) {
    query.set("location", params.location);
  }

  if (params.program) {
    query.set("program", params.program);
  }

  if (params.group) {
    query.set("group", params.group);
  }

  if (params.weekday != null && String(params.weekday) !== "") {
    query.set("weekday", String(params.weekday));
  }

  if (params.status && params.status !== "active") {
    query.set("status", params.status);
  }

  const queryString = query.toString();
  return queryString
    ? `/dashboard/schedules?${queryString}`
    : "/dashboard/schedules";
}
