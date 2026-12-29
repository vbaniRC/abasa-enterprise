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
  ended_at: string;
  duration_minutes: number;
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
