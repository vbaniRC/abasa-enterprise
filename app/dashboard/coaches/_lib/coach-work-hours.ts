export const COACH_WORK_TYPES = ["TRAINING", "OTHER"] as const;
export type CoachWorkType = (typeof COACH_WORK_TYPES)[number];

export const COACH_WORK_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
] as const;
export type CoachWorkStatus = (typeof COACH_WORK_STATUSES)[number];

/** One continuous work record cannot exceed 24 hours. */
export const COACH_WORK_MAX_DURATION_MINUTES = 1440;

export const COACH_WORK_DEFAULT_TIMEZONE = "Europe/Zagreb";

export const COACH_WORK_RECENT_LIMIT = 20;
export const COACH_WORK_REVIEW_LIMIT = 50;

export type CoachWorkRecord = {
  id: string;
  club_id: string;
  coach_id: string;
  training_session_id: string | null;
  work_date: string;
  started_at: string;
  ended_at: string | null;
  duration_minutes: number | null;
  measured_started_at: string | null;
  measured_ended_at: string | null;
  work_type: CoachWorkType;
  description: string | null;
  status: CoachWorkStatus;
  submitted_at: string | null;
  submitted_by: string | null;
  approved_at: string | null;
  approved_by: string | null;
  rejected_at: string | null;
  rejected_by: string | null;
  rejection_reason: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
};

export type CoachWorkSessionOption = {
  id: string;
  session_date: string;
  start_time: string;
  end_time: string;
  label: string;
};

export function isCoachWorkType(value: string): value is CoachWorkType {
  return (COACH_WORK_TYPES as readonly string[]).includes(value);
}

export function isCoachWorkStatus(value: string): value is CoachWorkStatus {
  return (COACH_WORK_STATUSES as readonly string[]).includes(value);
}

export function normalizeWorkDescription(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

export function otherWorkRequiresDescription(
  workType: CoachWorkType,
  description: string | null | undefined
) {
  if (workType !== "OTHER") {
    return false;
  }
  const normalized = normalizeWorkDescription(description);
  return !normalized || normalized.length < 3;
}

/**
 * Preview duration from club-local HH:MM values.
 * Equal times are zero duration. End before start crosses midnight.
 * This wall-clock helper is only a fallback when no work date is available.
 */
export function previewDurationMinutes(
  startLocal: string,
  endLocal: string
): number | null {
  const start = parseHm(startLocal);
  const end = parseHm(endLocal);
  if (start === null || end === null) {
    return null;
  }
  if (end === start) {
    return 0;
  }
  const minutes = end > start ? end - start : end + 24 * 60 - start;
  return minutes;
}

export function todayInTimeZone(timeZone: string, now: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveClubTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addCalendarDays(dateIso: string, days: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    return dateIso;
  }
  const utc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + days
  );
  return new Date(utc).toISOString().slice(0, 10);
}

/**
 * Convert a club-local date and HH:MM into a UTC instant.
 * Duration must use these instants so daylight-saving transitions stay accurate.
 */
export function zonedLocalDateTimeToUtcMs(
  dateIso: string,
  timeHm: string,
  timeZone: string
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeHm.trim());
  if (!dateMatch || !timeMatch) {
    return null;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const zone = resolveClubTimeZone(timeZone);
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utc));
    const gotYear = Number(parts.find((part) => part.type === "year")?.value);
    const gotMonth = Number(parts.find((part) => part.type === "month")?.value);
    const gotDay = Number(parts.find((part) => part.type === "day")?.value);
    const gotHour = Number(parts.find((part) => part.type === "hour")?.value);
    const gotMinute = Number(parts.find((part) => part.type === "minute")?.value);
    const gotAsUtc = Date.UTC(gotYear, gotMonth - 1, gotDay, gotHour, gotMinute, 0);
    const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
    const delta = wanted - gotAsUtc;
    if (delta === 0) {
      return utc;
    }
    utc += delta;
  }

  return utc;
}

export function durationMinutesFromLocalRange(input: {
  workDate: string;
  startLocal: string;
  endLocal: string;
  timeZone: string;
}): number | null {
  const startMinutes = parseHm(input.startLocal);
  const endMinutes = parseHm(input.endLocal);
  if (startMinutes === null || endMinutes === null) {
    return null;
  }
  if (endMinutes === startMinutes) {
    return 0;
  }

  const endDate =
    endMinutes < startMinutes
      ? addCalendarDays(input.workDate, 1)
      : input.workDate;
  const startedAt = zonedLocalDateTimeToUtcMs(
    input.workDate,
    input.startLocal,
    input.timeZone
  );
  const endedAt = zonedLocalDateTimeToUtcMs(
    endDate,
    input.endLocal,
    input.timeZone
  );
  if (startedAt === null || endedAt === null) {
    return null;
  }
  return Math.floor((endedAt - startedAt) / 60000);
}

export function durationMinutesFromTimestamps(
  startedAt: string | Date,
  endedAt: string | Date
): number {
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return 0;
  }
  return Math.floor((end - start) / 60000);
}

export function validateDurationMinutes(minutes: number | null): string | null {
  if (minutes === null || !Number.isFinite(minutes)) {
    return "Enter a valid start and end time.";
  }
  if (minutes <= 0) {
    return "Work duration must be greater than zero.";
  }
  if (minutes > COACH_WORK_MAX_DURATION_MINUTES) {
    return "Work duration cannot exceed 24 hours.";
  }
  return null;
}

export function canEditWorkRecord(status: CoachWorkStatus) {
  return status === "draft" || status === "rejected";
}

export function canSubmitWorkRecord(status: CoachWorkStatus) {
  return status === "draft" || status === "rejected";
}

export function canApproveWorkRecord(input: {
  status: CoachWorkStatus;
  submittedBy: string | null;
  actorId: string;
  isManager: boolean;
}) {
  return (
    input.isManager &&
    input.status === "submitted" &&
    Boolean(input.submittedBy) &&
    input.submittedBy !== input.actorId
  );
}

export function formatDurationMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  if (rest === 0) {
    return `${hours} h`;
  }
  return `${hours} h ${rest} min`;
}

export function formatWorkInstant(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function localTimeFromInstant(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

export function resolveClubTimeZone(value: string | null | undefined) {
  const candidate = value?.trim();
  if (!candidate) {
    return COACH_WORK_DEFAULT_TIMEZONE;
  }
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return COACH_WORK_DEFAULT_TIMEZONE;
  }
}

export function sliceTimeHm(value: string | null | undefined) {
  if (!value) {
    return "";
  }
  return value.slice(0, 5);
}

function parseHm(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}
