/** First token of a profile full_name, or null when unavailable. */
export function firstNameFromFullName(fullName: string | null | undefined) {
  if (!fullName) {
    return null;
  }

  const first = fullName.trim().split(/\s+/)[0];
  return first || null;
}

/**
 * Club-local "today" for Croatia-first dashboard metrics.
 * Uses Europe/Zagreb calendar date (not UTC) to avoid day-boundary drift.
 */
export function clubLocalTodayIso(now: Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Zagreb",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
