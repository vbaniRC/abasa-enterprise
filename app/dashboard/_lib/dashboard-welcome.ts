const EMAIL_SHAPED =
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

/** True when a candidate display name looks like an email address. */
export function isEmailShapedDisplayName(value: string | null | undefined) {
  if (!value) {
    return false;
  }

  return EMAIL_SHAPED.test(value.trim());
}

/**
 * Normalize a user-entered display name.
 * Returns null when empty/invalid; does not accept email-shaped values.
 */
export function normalizeDisplayName(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return null;
  }

  if (isEmailShapedDisplayName(trimmed)) {
    return null;
  }

  return trimmed;
}

/** First token of a profile full_name, or null when unavailable. */
export function firstNameFromFullName(fullName: string | null | undefined) {
  const normalized = normalizeDisplayName(fullName);
  if (!normalized) {
    return null;
  }

  const first = normalized.split(/\s+/)[0];
  return first || null;
}

/**
 * Prefer profiles.full_name, then Auth user_metadata.full_name.
 * Never treats email-shaped strings as a display name.
 */
export function welcomeDisplayName(
  profileFullName: string | null | undefined,
  userMetadata: Record<string, unknown> | null | undefined
) {
  const fromProfile = normalizeDisplayName(profileFullName);
  if (fromProfile) {
    return fromProfile;
  }

  const metaName = userMetadata?.full_name;
  if (typeof metaName === "string") {
    return normalizeDisplayName(metaName);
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
