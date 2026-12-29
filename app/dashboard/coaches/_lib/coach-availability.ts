export const COACH_AVAILABILITY_PAGE_SIZE = 50;

export type CoachAvailabilityStatus =
  | "available"
  | "unavailable"
  | "not_configured"
  | "conflict";

export type CoachAvailabilityReason = {
  code: string;
  label: string;
  session_id?: string;
  session_date?: string;
  start_time?: string;
  end_time?: string;
};

export type CoachAvailabilityEvaluation = {
  status: CoachAvailabilityStatus;
  reasons: CoachAvailabilityReason[];
  timezone?: string;
  fingerprint: string;
};

export type WeeklyInterval = {
  weekday: number;
  startMinutes: number;
  endMinutes: number;
};

export type WeeklySchedule = {
  effectiveStart: string;
  effectiveEnd: string | null;
  intervals: WeeklyInterval[];
};

export type UnavailabilityWindow = {
  category: "vacation" | "sick_leave" | "personal" | "other";
  startsAt: number;
  endsAt: number;
  cancelled?: boolean;
};

export type SessionWindow = {
  id: string;
  startsAt: number;
  endsAt: number;
  cancelled?: boolean;
  effectiveCoachIds: string[];
};

const CATEGORY_LABEL: Record<UnavailabilityWindow["category"], string> = {
  vacation: "Vacation",
  sick_leave: "Sick leave",
  personal: "Personal unavailability",
  other: "Other unavailability",
};

export function rangesOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
) {
  return startA < endB && startB < endA;
}

export function weeklyIntervalsOverlap(intervals: WeeklyInterval[]) {
  for (let i = 0; i < intervals.length; i += 1) {
    for (let j = i + 1; j < intervals.length; j += 1) {
      const left = intervals[i];
      const right = intervals[j];
      if (
        left.weekday === right.weekday &&
        left.startMinutes < right.endMinutes &&
        right.startMinutes < left.endMinutes
      ) {
        return true;
      }
    }
  }
  return false;
}

export function validateWeeklyIntervals(intervals: WeeklyInterval[]) {
  if (intervals.some((interval) => interval.weekday < 1 || interval.weekday > 7)) {
    return "Each interval needs a weekday from Monday to Sunday.";
  }
  if (intervals.some((interval) => interval.endMinutes <= interval.startMinutes)) {
    return "Each interval needs an end time after the start time.";
  }
  if (weeklyIntervalsOverlap(intervals)) {
    return "Weekly availability intervals cannot overlap.";
  }
  return null;
}

function weeklyScheduleForDate(schedules: WeeklySchedule[], date: string) {
  return schedules
    .filter(
      (schedule) =>
        schedule.effectiveStart <= date &&
        (schedule.effectiveEnd === null || schedule.effectiveEnd >= date)
    )
    .sort((left, right) => right.effectiveStart.localeCompare(left.effectiveStart))[0];
}

function dayCovered(
  intervals: WeeklyInterval[],
  weekday: number,
  startMinutes: number,
  endMinutes: number
) {
  let covered = startMinutes;
  const ordered = intervals
    .filter((interval) => interval.weekday === weekday)
    .sort((left, right) => left.startMinutes - right.startMinutes);
  for (const interval of ordered) {
    if (interval.startMinutes <= covered && interval.endMinutes > covered) {
      covered = interval.endMinutes;
    }
    if (covered >= endMinutes) return true;
  }
  return covered >= endMinutes;
}

export function evaluateCoachAvailability(input: {
  coachId: string;
  startsAt: number;
  endsAt: number;
  localStartDate: string;
  localEndDate: string;
  localStartMinutes: number;
  localEndMinutes: number;
  schedules: WeeklySchedule[];
  unavailability: UnavailabilityWindow[];
  sessions: SessionWindow[];
  excludeSessionId?: string | null;
}): CoachAvailabilityEvaluation {
  const reasons: CoachAvailabilityReason[] = [];
  let configured = true;

  if (input.endsAt <= input.startsAt) {
    return {
      status: "unavailable",
      reasons: [{ code: "invalid_range", label: "The time range is not valid" }],
      fingerprint: "invalid",
    };
  }

  const dates: string[] = [];
  const cursor = new Date(`${input.localStartDate}T00:00:00Z`);
  const last = new Date(`${input.localEndDate}T00:00:00Z`);
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  for (const date of dates) {
    const schedule = weeklyScheduleForDate(input.schedules, date);
    if (!schedule) {
      configured = false;
      if (!reasons.some((reason) => reason.code === "no_weekly_schedule")) {
        reasons.push({
          code: "no_weekly_schedule",
          label: "No weekly schedule configured",
        });
      }
      continue;
    }

    const weekday = isoWeekday(date);
    const dayIntervals = schedule.intervals.filter(
      (interval) => interval.weekday === weekday
    );
    const startMinutes =
      date === input.localStartDate ? input.localStartMinutes : 0;
    const endMinutes = date === input.localEndDate ? input.localEndMinutes : 24 * 60;

    if (dayIntervals.length === 0) {
      if (!reasons.some((reason) => reason.code === "unavailable_day")) {
        reasons.push({ code: "unavailable_day", label: "Unavailable" });
      }
    } else if (!dayCovered(schedule.intervals, weekday, startMinutes, endMinutes)) {
      if (!reasons.some((reason) => reason.code === "outside_weekly_availability")) {
        reasons.push({
          code: "outside_weekly_availability",
          label: "Outside weekly availability",
        });
      }
    }
  }

  for (const window of input.unavailability) {
    if (window.cancelled) continue;
    if (rangesOverlap(window.startsAt, window.endsAt, input.startsAt, input.endsAt)) {
      reasons.push({
        code: window.category,
        label: CATEGORY_LABEL[window.category],
      });
    }
  }

  for (const session of input.sessions) {
    if (session.cancelled) continue;
    if (input.excludeSessionId && session.id === input.excludeSessionId) continue;
    if (!session.effectiveCoachIds.includes(input.coachId)) continue;
    if (rangesOverlap(session.startsAt, session.endsAt, input.startsAt, input.endsAt)) {
      reasons.push({
        code: "overlapping_training_session",
        label: "Overlapping training session",
        session_id: session.id,
      });
    }
  }

  let status: CoachAvailabilityStatus = "available";
  if (reasons.some((reason) => reason.code === "overlapping_training_session")) {
    status = "conflict";
  } else if (
    reasons.some((reason) =>
      ["vacation", "sick_leave", "personal", "other"].includes(reason.code)
    )
  ) {
    status = "unavailable";
  } else if (!configured) {
    status = "not_configured";
  } else if (reasons.length > 0) {
    status = "unavailable";
  }

  return {
    status,
    reasons,
    fingerprint: `${status}:${reasons.map((reason) => reason.code).join(",")}`,
  };
}

export function isoWeekday(date: string) {
  const value = new Date(`${date}T00:00:00Z`).getUTCDay();
  return value === 0 ? 7 : value;
}

export function availabilityStatusLabel(status: CoachAvailabilityStatus) {
  if (status === "not_configured") return "Not configured";
  if (status === "unavailable") return "Unavailable";
  if (status === "conflict") return "Conflict";
  return "Available";
}

export function neutralUnavailabilityLabel(category: string) {
  if (category === "vacation") return "Vacation";
  if (category === "sick_leave") return "Unavailable";
  if (category === "personal") return "Personal unavailability";
  return "Other unavailability";
}

export function formatClubDateTime(
  value: string,
  timezone: string,
  options?: { fullDay?: boolean; end?: boolean }
) {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return value;
  const display = options?.fullDay && options.end
    ? new Date(instant.getTime() - 1)
    : instant;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: options?.fullDay ? undefined : "2-digit",
    minute: options?.fullDay ? undefined : "2-digit",
    hourCycle: "h23",
  }).format(display);
}

export function clubLocalDate(timezone: string, instant = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function addIsoDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function scheduleForDate<T extends {
  effective_start: string;
  effective_end: string | null;
  superseded_at: string | null;
}>(schedules: T[], date: string) {
  return schedules
    .filter(
      (schedule) =>
        !schedule.superseded_at &&
        schedule.effective_start <= date &&
        (!schedule.effective_end || schedule.effective_end >= date)
    )
    .sort((left, right) => right.effective_start.localeCompare(left.effective_start))[0];
}
