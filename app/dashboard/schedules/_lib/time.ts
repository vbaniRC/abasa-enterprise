/**
 * Schedule times are Club-local wall-clock values for v1.
 * Do not convert recurring local times to UTC.
 */

/** Normalize Postgres/HTML time to HH:MM for display and form values. */
export function formatScheduleTime(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const match = /^(\d{2}):(\d{2})(?::\d{2})?/.exec(value.trim());
  if (!match) {
    return value;
  }

  return `${match[1]}:${match[2]}`;
}

export function formatScheduleTimeRange(
  startTime: string,
  endTime: string
): string {
  return `${formatScheduleTime(startTime)}–${formatScheduleTime(endTime)}`;
}

/** Accept HH:MM or HH:MM:SS and return HH:MM:SS for Postgres time. */
export function normalizeScheduleTimeInput(value: string): string | null {
  const trimmed = value.trim();
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);

  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] ? Number(match[3]) : 0;

  if (
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }

  return `${match[1]}:${match[2]}:${String(seconds).padStart(2, "0")}`;
}

export function compareScheduleTimes(
  startTime: string,
  endTime: string
): number {
  return startTime.localeCompare(endTime);
}
