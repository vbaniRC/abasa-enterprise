/** First token of a profile full_name, or null when unavailable. */
export function firstNameFromFullName(fullName: string | null | undefined) {
  if (!fullName) {
    return null;
  }

  const first = fullName.trim().split(/\s+/)[0];
  return first || null;
}

/**
 * Prefer profiles.full_name, then Auth user_metadata.full_name
 * (same fallback order as Manager Settings display name).
 */
export function welcomeDisplayName(
  profileFullName: string | null | undefined,
  userMetadata: Record<string, unknown> | null | undefined
) {
  if (profileFullName && profileFullName.trim()) {
    return profileFullName.trim();
  }

  const metaName = userMetadata?.full_name;
  if (typeof metaName === "string" && metaName.trim()) {
    return metaName.trim();
  }

  return null;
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
